VERDICT: PASS

# Q1 Review — Ink latency and frame-time benchmarks, perf HUD, `npm run bench`

- **Reviewer:** `gemini-4-neon` (cross-family UI review per owner rule, 2026-12-08)
- **Author:** `claude-opus-5-5`
- **Branch / Head reviewed:** `Kav-1n/q1-perf` @ `034a27c` (base `6091088` via `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`, merged in `e049228`)
- **Date:** 2026-12-09 (UTC)
- **Issue counts:** 0 blockers, 0 majors, 2 minors, 3 nits (1 pre-existing B12/B13 dark-theme seam flagged for D4)

---

## 1. CI Gate, Bench Run, and Commit Chain

- **Commit chain verified:**
  - `git diff --stat 1a38935..2305214` → **only** `docs/perf/bench-baseline.json` (+114 lines).
  - `git diff --stat 2305214..034a27c` → **only** `docs/notes/Q1.md` (+637/−119 lines).
- **Author's queued `npm run bench` rerun (on `1a38935`, committed as `2305214`):** exit 0 (07:50:48–07:58:31 UTC, ticket 22, slot 1, `queued, nice 10`, seed `0x5101`). Vitest group: 185.3 s, calibration 34.17 ms, load 40.42 → 22.07 / 16. Playwright group (`perf-chromium`, `--workers=1`): 11/11 passed, 276.4 s, calibration 26.61 ms, load 22.07 → 26.80 / 16. Wrote `docs/perf/bench-baseline.json` (49 rows, 27,499 B < 32 KB). Note: the baseline was taken while the server was moderately busy (load 22–40 on 16 vCPUs, 1.4–2.5× vCPU count), and the 7-second overlap with the builder's cancelled `vitest related` check affected only the start of the Vitest group.
- **Author's queued CI gate (on `2305214`, non-docs tree identical to `034a27c`):** exit 0 (08:11:03–08:31:03 UTC, ticket 24, slot 2, 20m 0s, load 26.45 → 32.07 / 16). Passed all 10 non-E2E CI stages: `format:check`, `lint` (0 warnings), `typecheck` (4/4), `tokens:check` (294/294), `test:coverage` (367/367 files, 4,426/4,426 tests, 89.64% statements / 80.48% branches / 88.78% functions / 91.43% lines), `build`, `check:dist` (399 files + CSP), `check:bundle` (library entry 192.9 KB gz ≤ 200 KB, editor chunk 225.4 KB gz ≤ 250 KB, precache 9.90 MB ≤ 12 MB), `check:deps` (597 pkg / 105 runtime), `audit` (0 high/prod vulns).
- **Reviewer's E2E & bench runs on `034a27c` (`E2E_PORT=5895`, `nice -n 10`, `timeout`):**
  - `npx playwright test --list` (default projects): `Total: 1124 tests in 45 files`, **0** `@perf` tests (R5 verified).
  - `e2e/gestures-hud.spec.ts` (`chromium-landscape`, `--workers=2`): **5 passed, 1 skipped** (20.0s; load 48.70 → 45.21).
  - `e2e/gestures-hud.spec.ts` (`webkit-landscape`, `--workers=2`): **5 passed, 1 skipped** (26.0s; load 40.65 → 49.35).
  - `e2e/b13/settings.spec.ts` (`chromium-landscape`, `--workers=2`): **7 passed** (37.7s; load 47.16 → 42.05).
  - `NEN_PERF=1 npx playwright test e2e/perf/ink-and-app.perf.spec.ts --project=perf-chromium -g 'HUD and Export ink trace' --workers=2`: **1 passed** (9.2s; load 41.49 → 42.16).
  - `npx vitest bench src/test/bench/trace.bench.ts --run --project "node*"`: **1 passed** (2.13s; load 44.96 → 45.12). Rerun p50s: `off 0.053` / `ring-off 0.066` / `ring-on 0.218` µs/event (`ringSize: 7201`) vs baseline `0.102 / 0.100 / 0.181` µs/event (delta +0.15 µs/event, ~0.004% of the 4 ms P-MOVE budget; variation within server load noise).
  - Temporary probes (`src/test/bench/__probe__q1r.test.ts`, 4/4 passed in 3.61s; `e2e/__probe__q1r.spec.ts`, 1/1 passed in 1.1m, load 48.88 → 59.41): both deleted immediately after running.

---

## 2. Probe Table

### 2a. Benchmark Matrix Measurement Validity (`P-WET`..`P-AUD`)

| Row | Measures what its name claims? | Probe / Evidence | Expected | Actual | Status |
|---|---|---|---|---|---|
| `P-WET` | **Yes** | Read `e2e/perf/ink-and-app.perf.spec.ts:174-223`: dispatches pen `pointermove` and reads wet canvas pixels in the same task before next rAF (3 warmups, 7 strokes × 20 moves). | Non-zero wet alpha in same task (hard assert 1.0) | 1.0 across 126 checked moves (`bench-baseline.json:85`) | **OK** |
| `P-MOVE` | **Yes** | Read `ink-and-app.perf.spec.ts:224-365`, `src/test/ink/ink.bench.ts`, `src/test/bench/trace.bench.ts`: times browser dispatch, engine `moveMsP95`/`wetMsP95`, layout-getter spy during moves (HUD hidden), builder push+peek, rbush eraser, and trace ring A/B. Reran `trace.bench.ts` at load 44.96→45.12. | Real handlers, 0 layout reads during moves, ring A/B + node µs/event | Dispatch p95 0.8 ms, engine move p95 1.0 ms, wet p95 0.3 ms, 0 mid-stroke layout reads; trace rerun 0.218 µs on vs 0.066 µs ring-off | **OK** |
| `P-PAN` | **Yes** | Read `ink-and-app.perf.spec.ts:367-498` & `ink.bench.ts:453-489`: seeds `generate3000StrokePage()` and `pencilShadingFixture()`, runs 90-frame idle floor + 3 warmup / 7 measured two-finger pans & pinches, times intervals, `MessageChannel` busy time, and settle to settled-scale coverage + 500 ms quiet. | Real pan/pinch on 3,000-stroke & pencil pages + rbush tile query | Pan 36.4/43.6 fps, pinch 38.9 fps, pinch settle 1,210.4 / 805.5 ms p95; rbush tile query 1.062 ms p95 | **OK** |
| `P-COMMIT` | **Yes** | Read `src/test/bench/store.bench.ts:57-228`: real `DocStore` on `fake-indexeddb`, `setStroke` + `flush()` (5w/60n), fresh-handle cold open of 1,000 committed ops (3w/7n, timing `open()` only), `loadDevice`, `reconcilePurges`, `runBlobGc` over 21 notebooks. | Real `DocStore` commit, cold replay, and boot sweeps | Commit 0.47 ms p95, replay-1000 30.14 ms p95, `loadDevice` 88.74 ms, `reconcilePurges` 57.99 ms, `runBlobGc` 738.35 ms | **OK** |
| `P-XFORM` | **Yes** | Read `src/test/ink/ink.bench.ts:420-451`: binds `const bake = bakeTransform; const encode = encodeStroke;` outside loop on `transformMeasureFixture(1000)` (3w/15n), avoiding Vitest export-getter overhead. Browser worker round-trip explicitly marked `not measured` (optional). | Direct function refs on 1,000 strokes | 38.04 ms p50 / 59.51 ms p95 (misses < 20 ms) | **OK** |
| `P-OPEN` | **Yes** | Read `ink-and-app.perf.spec.ts:500-536`: seeds `generate100PageNotebook()` (100 × 50 strokes), navigates from Library heading (`#/`) to notebook and times to first ink tile (3w/7n). | Library-to-first-ink-tile navigation | 96.9 ms p50 / 128.8 ms p95 (pass ≤ 500 ms) | **OK** |
| `P-COLD` | **Yes** | Read `ink-and-app.perf.spec.ts:538-642`: activates SW, sets `context.setOffline(true)`, reloads, observes `h1` `"All notebooks"` + next rAF + `layout-shift` PerformanceObserver for 1 s after (3w/7n). | Offline SW reload to Library + CLS < 0.001 | 187.2 ms p50 / 280.7 ms p95 (pass ≤ 1.5 s); CLS 0 | **OK** |
| `P-PDF` | **Yes** | Read `src/test/bench/pdf.bench.ts` & `ink-and-app.perf.spec.ts:644-687`: 20-page 2,000-stroke `exportNotebookPdf` (real plan + structured-cloned in-process export worker, 3w/7n), deterministic 1,000-stroke size delta over 4 blank pages, `generateSyntheticPdf(100|500)` timing, and browser 100-page PDF import to first dark pixels (3w/7n, unique seeds). | Real export, size formula, fixture build, 100-page import | Export-20 1,761.6 ms wall p95 (pass); size 874.28 / 707.05 / 507.06 KB (miss / miss / rec); import-100 906.7 ms p95 (pass); synth-100 18.23 ms p50 (pass) | **OK** |
| `P-MEM` | **Yes** | Read `ink-and-app.perf.spec.ts:689-818`: imports `generateSyntheticPdf(500)`, wheel-scrolls down and up, samples `tileBytes` & `openPageDocs` every frame (730 samples), hard-asserts `tileMB <= 250` and at-rest/end-of-scroll `openPageDocs <= visible + 12`. | 500-page scroll, tileMB ≤ 250, page docs ≤ visible + 12 at rest | Tile max 166.43 MB (pass); at-rest excess 0 (95 samples), moving max excess 1 (2 samples, finding) | **OK** |
| `P-SRCH` | **Yes** | Read `src/test/bench/search.bench.ts`: builds real `createSearchCore()` over `generate10000PageSearchCorpus()`, 3 warmup passes × 20 keystrokes, times all 407 keystrokes (splits 1-char vs 2+ char). Browser 10k row explicitly `not measured` (IDB seed budget). | 10,000-page MiniSearch query per keystroke | 27.09 ms p50 / 168.08 ms p95 (1-char p95 274.5 ms, 2+ char p95 125.65 ms; misses ≤ 150 ms) | **OK** |
| `P-HWR` | **Yes** | Read `ink-and-app.perf.spec.ts:820-911`: downloads B10's shipped `Xenova/trocr-small-handwritten` from built `dist-e2e`, 3 warmups + 7 synthetic lines via `recognition.recognizeLine(..., 'foreground')`. PP-OCRv5 explicitly `not measured` (R3: no model pinned). | Real B10 recognition worker, PP-OCRv5 `not measured` per R3 | 1,307.1 ms p50 / 1,489.5 ms p95 (misses ≤ 800 ms), synthetic CER 0; PP-OCRv5 `not measured` | **OK** |
| `P-AUD` | **Yes** | Read `src/test/bench/audio.bench.ts`: times `writeRecChunk` of 16 KB chunks (strict durability, 3w/60n, wall + CPU). 1,000-stroke replay redraw explicitly `not measured` on server (covered by B8 jsdom < 2.0 ms + iPad protocol Step 4). | Real `writeRecChunk` 1 s flush overhead | 0.183 ms p50 / 0.28 ms p95 wall (0.768 ms p95 CPU) | **OK** |

### 2b. System, HUD, Fixtures, and Policy Probes

| Property | Probe | Expected | Actual | Status |
|---|---|---|---|---|
| Fixture determinism & sizes | Vitest `__probe__q1r.test.ts` (seed `0x5101`, hashed twice) | Identical SHA-256 across runs; 3,000 decodable strokes across all 6 tools; 100×50 notebook; 10,000 search pages; 100-page PDF readable by `@cantoo/pdf-lib` | All 4 assertions passed (2.39 s) | **OK** |
| 120-frame ring & cadence + zero cost when off | Vitest `__probe__q1r.test.ts` (`createDiagnostics` with mock rAF) | 0 rAF calls & identical snapshot when off; 16.7 ms → `60Hz`, 8.3 ms → `120Hz`, 120-frame cap, `over20MsCount` | Passed (3 ms) | **OK** |
| `engine.ts` zero cost when HUD off | Code audit of `src/engine/core/engine.ts:529-544,1102,1146-1158` | `trace.tap()` returns on boolean; `tiltX`/`tiltY` after `if (!diagnostics.enabled) return;`; `resolveRouterConfig(palm, null) === resolveInputConfig(palm)` | All 3 verified exact | **OK** |
| `?predict=` isolation & non-persistence (R7) | Vitest `__probe__q1r.test.ts` + Playwright `__probe__q1r.spec.ts` | `?predict=2` alone ignored; `?predict=9/-1/x` ignored; `?hud=1&predict=1` shows `on (1/16 ms)`; reload hides HUD and keeps `diagnostics.prediction === true` | All passed | **OK** |
| Trace export local-only & replayable (R8) | Playwright `page.on('request')` on Export click + Vitest `parseTrace`/`fromTraceEvent` | 0 network requests, `.nentrace.json` download, parses and replays at shifted origin | 0 network requests, `notenoughnotes-20261209-084536.nentrace.json`, replay passed | **OK** |
| `?hud=1` + Settings Export ink trace | Code audit `SettingsRows.tsx:363,512` + `ink-and-app.perf.spec.ts:1020` vs `ipad-protocol.md:78-82` | Export button reachable during `?hud=1` session as Step 0 instructs | Hidden unless `diagnostics.hud` device switch is also toggled on | **DEFECT (#1, minor)** |
| HUD layout, pointer-events, Pen row at 320–1366 pt | Playwright `__probe__q1r.spec.ts` (320, 507, 1024, 1366 × light/dark) | `pointer-events: none`, 0 `dt`/`dd` overlap, 0 horizontal overflow, does not cover toolbar | All 8 combinations passed (`overlaps: []`, `overflowX: false`, `coversToolbar: false`) | **OK** |
| Settings axe, 44 pt targets, overflow (320–1366 pt) | Playwright `__probe__q1r.spec.ts` (light & dark, `diagnostics.hud` on) | 0 axe violations, targets ≥ 44×44 pt, 0 overflow | All 8 combinations axe-clean; switch `52×44`, button `167×44`, `pageOverflowX: false` | **OK** |
| No dev server in E2E/perf | `grep` `playwright.config.ts` & `e2e/perf/*.ts` | `vite preview --mode e2e --outDir dist-e2e` | `playwright.config.ts:92` uses `vite.js preview --mode e2e --outDir dist-e2e`; 0 `vite dev` hits | **OK** |
| Boundary & bundle isolation (R9) | `git diff -- scripts/eslint-plugin-nen/index.js` + `grep` `dist/assets/` | Only `'@cantoo/pdf-lib'` in `test.allowedPackages`; 0 pdf-lib in `index-*.js`/`editor-*.js` | Verified exact; pdf-lib only in lazy `export-*`, `pdf-*`, `licenses-*` | **OK** |
| Dependencies & binary fixtures (R3) | `git diff -- package.json package-lock.json` + `git ls-files` > 100 KB | Only `"bench"` script added; 0 lockfile changes; 0 Q1 files > 100 KB | Verified exact | **OK** |

---

## 3. Issues (Most Severe First)

### 1. MINOR — Export ink trace & Stroke prediction rows stay hidden in Settings when HUD is opened via `?hud=1`
- **File:** `src/app/keyboard/SettingsRows.tsx:363,512` (vs `docs/perf/ipad-protocol.md:78-82,104-105`)
- **What is wrong:** `GestureSettingsSection` gates `q1-row-prediction` and `q1-row-export-trace` solely on `useDeviceSetting(device, 'diagnostics.hud')`, ignoring `isHudForced()` (`?hud=1` / `⌥⇧⌘D` session force). However, `docs/perf/ipad-protocol.md` Step 0 tells the owner to export an ink trace after each step, and Step 1 runs `?hud=1&predict=0` / `?hud=1&predict=2` in a Safari tab without toggling the Settings switch.
- **Evidence:** In `src/app/keyboard/SettingsRows.tsx:363,512`, `{hud ? (...) : null}` checks only `device.get('diagnostics.hud')`. Even Q1's own `@perf` HUD test (`e2e/perf/ink-and-app.perf.spec.ts:942,1018-1020`) opens `?hud=1&predict=0`, navigates to `#/settings/gestures`, and has to click `b12-row-hud`'s switch before `q1-export-trace` appears.
- **Suggested fix:** Subscribe to `subscribeHudForced` / `isHudForced` in `GestureSettingsSection` and render the two rows when `hud || forced` (or explicitly note in `ipad-protocol.md` Step 0 to switch `Diagnostics HUD` on in Settings if using `?hud=1`).

### 2. MINOR — HUD `Open page docs` flags red at 14 when two pages are visible
- **File:** `src/app/editor/hud/DiagnosticsHud.tsx:176-179` (`PAGE_DOC_WINDOW = 13` in `src/app/editor/hud/limits.ts`)
- **What is wrong:** The HUD compares `openPageDocs` against a fixed `13`, so `14` with two pages on screen shows red + semibold even though the P-MEM ruling (`ADR-0002` §11 / `ARCHITECTURE.md` §7.2) allows `visible + 12` (14 with two pages visible).
- **Evidence:** `DiagnosticsHud.tsx:178` (`alert: pageDocs > PAGE_DOC_WINDOW`).
- **Assessment:** **Acceptable for now.** Showing `visible + 12` requires exposing a visible-range API from the engine, which is outside Q1's three approved `engine.ts` edits, and `docs/perf/ipad-protocol.md:72` already documents that 14 with two visible pages is normal. Follow up when adding the visible-range API (can be paired with deferred item #10).

### 3. NIT — `Display cadence` `p10 < 12.5 ms` can misread 60 Hz as `120 Hz` under heavy frame jank
- **File:** `src/engine/diagnostics/diagnostics.ts:21,154`
- **What is wrong:** `frameStats()` classifies display cadence using `rank(sorted, 0.1) < 12.5`. Under heavy CPU stalls (load ~50–59 on this server), Chromium fires catch-up rAF callbacks < 12.5 ms apart after long stalls, causing `Display cadence` to display `120 Hz` on a 60 Hz headless display.
- **Evidence:** Observed in `.shots/Q1-review/hud-320-dark.png`, `hud-507-{light,dark}.png`, `hud-1024-{light,dark}.png`, and `hud-1366-{light,dark}.png` (all showing `Display cadence: 120 Hz` while `Frame rate` was 3–32 Hz and `Frame time p50` was 40–63 ms).
- **Suggested fix:** On a real unloaded iPad, steady frames sit cleanly at 8.3 ms or 16.7 ms, so this does not block H1. Optionally use `p25` (or require `frameMsP50 < 12.5` when `over20MsCount` is high) in a follow-up.

### 4. NIT — `"Frame time p50 / p95 / max"` wraps to 3 lines at 320–507 pt
- **File:** `src/ui/strings/editor.ts:805`
- **What is wrong:** At 320 pt and 507 pt, the label wraps to `Frame time / p50 / p95 / / max` (2 lines at 1024–1366 pt). Readable with zero overlap; V1 may want a tighter label (e.g. `Frame ms (p50/95/max)`).

### 5. NIT (Pre-existing, not Q1) — B13 Gesture Test Pad renders as a stark white rectangle in dark Settings
- **File:** `src/app/settings/GestureTestPad.tsx` / `src/app/keyboard/testPad.ts` (`createScratchNotebook`)
- **What is wrong:** Confirmed older than Q1 (neither file was touched by Q1). `GestureTestPad.module.css:33` sets `--bg-surface`, but the mounted scratch `Engine` paints a default white paper canvas over it with clipped dark gutters on the left and right.
- **Evidence:** Visible in `.shots/Q1/perf-chromium-settings-q1-rows-dark.png`, `.shots/Q1-review/settings-507-dark.png`, and `.shots/Q1-review/settings-1366-dark.png`.
- **Recommendation for D4:** **Yes, log as a dark-theme polish defect for D4** (or B12/B13 follow-up): either default the scratch notebook to Night Slate paper (`#222129`) with light ink in dark theme, or style the white sheet with a clean border/inset.

---

## 4. Ranking of the 10 Deferred Bottlenecks (Before PWA Ships)

| Rank | Deferred item (from `docs/notes/Q1.md`) | Real vs Server Artefact | Must fix before PWA ships? | Reasoning |
|---|---|---|---|---|
| 1 | **#3 P-PDF export size** (874.3 / 707.1 KB per 1k strokes vs 180 / 60 KB) | **Real** (deterministic) | **Yes (B7f)** | 4.9× and 11.8× over PRD `PDF-2`; independent of server load or GPU. |
| 2 | **#2 Pinch settle on heavy pages** (1.21 s p95 on 3k strokes, 806 ms on pencil vs 250 ms) | **Real** (architectural; 1,240–1,320 tile mutations, misses at every load 22–77) | **Yes** | Nearly 5× over budget; redrawing every tile before visible tiles settle will be visibly blurry on iPad too. Needs visible-first / progressive tile promotion. |
| 3 | **#4 P-SRCH 1-char prefix queries** (274.5 ms p95 vs 150 ms; overall 168.1 ms p95) | **Real** (MiniSearch prefix fan-out at 10k pages; 2+ chars pass at 125.7 ms) | **Yes (B10 follow-up 14)** | First keystroke in a large library stalls > 250 ms; straightforward fix (min-prefix length, debounce, or result cap). |
| 4 | **#5 P-XFORM 1,000-stroke bake + encode** (38.0 ms p50 / 59.5 ms p95 vs < 20 ms) | **Real, load-amplified** (27.5 ms even at load 11.7; L30) | **Verify in H1; likely optimise** | Apple Silicon single-core is faster than loaded EPYC vCPU, so iPad may land near ~15–25 ms; worth checking in H1 and optimising if > 20 ms. |
| 5 | **#6 `runBlobGc`** (738 ms p95 over 21 empty notebooks) | **Real** (O(notebooks × pages) full sweep) | **Should fix before large libraries (Q3)** | Acceptable if strictly idle-sliced for 20 notebooks, but scales linearly and will burn battery/CPU at 200+ notebooks. |
| 6 | **#7 P-HWR TrOCR** (1.31 s p50 / 1.49 s p95 vs 800 ms) + PP-OCRv5 unmeasured | **Mixed** (WASM CPU on loaded server + model size) | **Defer to H1 + owner 3A** | Measure on real iPad (Step 3) before switching models; pin PP-OCRv5 in a dedicated model-fetch task (R3). |
| 7 | **#10 P-MEM moving excess** (+1 doc in 2/730 moving samples, 0/95 at rest) | **Real minor race** (likely 1-frame camera/window lag) | **No** | Zero excess at rest and at end of scroll; low risk of Jetsam. |
| 8 | **#8 HUD page-docs red flag at 14 (2 visible pages)** | **Real minor HUD limit** | **No** | Diagnostics-only; documented in `ipad-protocol.md:72`. |
| 9 | **#1 P-PAN server frame rate** (36.4–43.6 fps vs 55 fps) | **Server artefact** (GPU-less software compositing of 70–96 canvases / 13–23 Mpx; 0 tile mutations during pan; load 22–77) | **No (H1 iPad decides)** | Same 38.9 fps on 3,000-stroke and 74-stroke pages proves software compositing dominates, not ink/JS. |
| 10 | **#9 Synthetic 500-page PDF fixture build** (95.5 ms p50) | **Test-fixture only** | **No** | Never shipped; 100-page fixture passes ≤ 50 ms at 18.2 ms. |

The builder's decision to make **no hot-path edits** under R4 is well-justified: every real miss either belongs to another task (`B7f`, `B10`, `Q3`) or requires an architectural/engine-contract change (progressive tile promotion) outside R4's local-fix scope.

---

## 5. Screenshot Inspection

### Builder's shots (`.shots/Q1/` and `.shots/Q1/before-fix/`)
- `before-fix/perf-chromium-hud-light.png`: confirms the pre-fix overlap where `Pen` was covered by `pressure 0.00 · …`.
- `before-fix/perf-chromium-settings-q1-rows-light.png`: confirms the pre-fix duplicate `Export ink trace` row title and cramped download icon.
- `perf-chromium-hud-light.png` & `perf-chromium-hud-dark.png`: HUD cleanly tucked top-left below `< Geometry notes`, clear of the toolbar, `Pen` label completely clear of its wrapped value, red+semibold alert styling legible in both themes.
- `perf-chromium-settings-q1-rows-light.png` & `-dark.png`: `Diagnostics HUD` (on), `Stroke prediction` with hint (on), single pill `Export ink trace` button with well-spaced icon, `Show touch details` (off). Dark shot shows B13's pre-existing white Test Pad rectangle.

### Reviewer's shots (`.shots/Q1-review/`, 16 PNGs, all inspected)
- `hud-320-light.png`, `hud-320-dark.png`: HUD fits 260 px wide below compact toolbar, zero horizontal overflow, `Pen` label completely clear of its 4-line value (`minmax(min-content, 1fr) auto` verified at 320 pt), `Frame time p50 / p95 / max` wraps cleanly to 3 lines. Dark shot shows `Display cadence: 120 Hz` under load (Nit #3).
- `hud-507-light.png`, `hud-507-dark.png`: HUD 260 px wide below toolbar, zero overlap, crisp alignment in both themes; `Display cadence: 120 Hz` under load (Nit #3).
- `hud-1024-light.png`, `hud-1024-dark.png`: HUD 296 px wide tucked in upper-left corner below `< Geometry notes`, > 85% canvas unobstructed, pen stroke visible, zero overlap.
- `hud-1366-light.png`, `hud-1366-dark.png`: HUD 296 px wide in upper-left corner, generous canvas space, crisp contrast in both themes.
- `settings-320-light.png`, `settings-320-dark.png`: Compact single-column Settings → Gestures → Advanced; `Diagnostics HUD` (on), `Stroke prediction` + 4-line hint (on, 52×44 pt), `Export ink trace` pill button (167×44 pt), `Show touch details` (off); zero horizontal overflow, axe clean.
- `settings-507-light.png`, `settings-507-dark.png`: Full Gestures pane visible including Test Pad + Advanced; dark shot shows B13's white Test Pad rectangle; Q1 controls crisp and axe clean.
- `settings-1024-light.png`, `settings-1024-dark.png`: Two-pane Settings sheet over editor (HUD visible behind scrim); all Q1 controls aligned, 44 pt targets verified, axe clean.
- `settings-1366-light.png`, `settings-1366-dark.png`: Spacious two-pane Settings sheet over editor; dark shot shows B13's white Test Pad strip at top; Q1 rows crisp, axe clean.

---

## 6. Copy for the Owner (New User-Visible Strings)

### `src/ui/strings/en.ts` (`// region Q1`)

| Key | English text | Where it shows |
|---|---|---|
| `settings.diagnosticsPrediction` | Stroke prediction | Settings → Gestures → Advanced (switch label, when Diagnostics HUD is on) |
| `settings.diagnosticsPredictionHint` | Draws a short predicted tail ahead of the Pencil so ink keeps up with fast strokes. This switch applies only while the Diagnostics HUD is on. | Settings → Gestures → Advanced (hint under Stroke prediction switch) |
| `settings.diagnosticsExportTrace` | Export ink trace | Settings → Gestures → Advanced (pill button label, when Diagnostics HUD is on) |

### `src/ui/strings/editor.ts` (`// region Q1`)

| Key | English text | Where it shows |
|---|---|---|
| `hud.cadence` | Display cadence | Diagnostics HUD overlay row label |
| `hud.frameTime` | Frame time p50 / p95 / max | Diagnostics HUD overlay row label |
| `hud.msTriple` | `{p50} / {p95} / {max} ms` | Diagnostics HUD overlay value (Frame time row) |
| `hud.overBudget` | Frames over 20 ms | Diagnostics HUD overlay row label |
| `hud.ofLimit` | `{value} / {limit}` | Diagnostics HUD overlay value (Frames over 20 ms, Tile memory, Open page docs) |
| `hud.prediction` | Prediction | Diagnostics HUD overlay row label |
| `hud.predictOn` | `on ({samples}/{ms} ms)` | Diagnostics HUD overlay value (Prediction row, when on) |
| `hud.predictOff` | off | Diagnostics HUD overlay value (Prediction row, when off) |
| `hud.pageDocs` | Open page docs | Diagnostics HUD overlay row label |
| `hud.penTilt` | `tilt X {x}° · Y {y}°` | Diagnostics HUD overlay value (Pen row, line 2) |

---

## 7. Checked and Fine

- **Allowed paths & scope:** All 46 changed files are within `Q1.md` allowed paths, R9 (`eslint-plugin-nen`), or coordinator-approved extra paths (`trace{,.test}.ts`, `engine.ts`, `strings/editor.ts`, `src/test/services.ts`). No coordinator-owned docs edited; `src/ink/**` untouched (v1 goldens unchanged).
- **`docs/perf/ipad-protocol.md`:** Covers all 5 owner steps (240 fps tip-to-ink, R4a 120 Hz vs 60 Hz & WebKit Bug 284852, 500-page PDF + HWR Jetsam, 30-min audio battery delta, ClipboardItem PNG) plus Step 0 trace export, optional quick checks, and fill-in summary table. All real-iPad paths/figures are properly marked **(unverified)** or blank for H1.
- **`src/ui/strings/` parity:** Every Q1 key is preceded by a `// src:` comment and placed in `// region Q1`.
- **Unverified (requires real iPad in H1):** 240 fps tip-to-ink latency, ProMotion 120 Hz vs 60 Hz cadence & WebKit Bug 284852 coalescing under palm, real-iPad GPU pan/pinch fps, 500-page PDF Jetsam stability, 30-minute audio battery delta, `ClipboardItem` PNG paste into Apple Notes/Freeform, and iPadOS trace download destination.

---

## Re-check 1 (2026-12-09 — `8d91bde..9bf662f`)

**VERDICT: PASS (Re-check 1).** 0 blockers, 0 majors, 0 new findings. Both Minor #1 and Nit #3 from the initial review are cleanly resolved and pinned by unit tests and mutations.

### Items Verified

1. **Minor #1 (`2d4a631`, `src/app/keyboard/SettingsRows.tsx:366-367,516`):**
   - `GestureSettingsSection` now subscribes to `subscribeHudForced` / `isHudForced` via `useSyncExternalStore` and gates `q1-row-prediction` and `q1-row-export-trace` on `hudShown = hud || hudForced`, while the `Diagnostics HUD` switch still reads only `diagnostics.hud`.
   - Verified a session force (`?hud=1` or `setHudForcedByHook`) never writes `diagnostics.hud`, and both rows appear/disappear live when the force changes.
   - The two new tests in `src/app/keyboard/SettingsRows.test.tsx:296-334` pin both `?hud=1` (switch `aria-checked="false"`, rows dropped on `clearHudForced()`) and live `setHudForcedByHook(true/false)`.
   - **Mutation M1 (`/tmp/nen-q1r-mut`, `{hudShown ? (` → `{hud ? (`):** `SettingsRows.test.tsx` exited 1 (`2 failed | 15 passed`), failing the exact two new tests (`:306` and `:327`).
2. **Nit #3 (`460f3f7`, `src/engine/diagnostics/diagnostics.ts:18-24,148-158`):**
   - `Display cadence` now uses median `p50 < 12.5 ms` (`CADENCE_120HZ_MS`) instead of `p10 < 12.5 ms`.
   - **Judgment:** Acceptable for H1's iPad protocol. Under steady ProMotion (8.3 ms) or 60 Hz (16.7 ms) cadence the median is unambiguous, and eliminating false `120 Hz` reads on janky 60 Hz displays is strictly better for H1; reading `60 Hz` while > 50% of frames on a 120 Hz screen run long accurately reflects the effective cadence. `docs/perf/ipad-protocol.md:63` documents this rule truthfully.
   - **Mutation M2 (`/tmp/nen-q1r-mut`, `p50 < CADENCE_120HZ_MS` → `rank(sorted, 0.1) < CADENCE_120HZ_MS`):** `diagnostics.test.ts` exited 1 (`2 failed | 10 passed`), failing the exact two new tests (`:207` and `:214`).
3. **`docs/perf/ipad-protocol.md` (`2d4a631`, `460f3f7`):** Lines 46–50 and 63 now match the app (`?hud=1` shows both rows while the switch stays off; `⌥⇧⌘D` behaviour clarified; median cadence rule documented).
4. **`e2e/perf/ink-and-app.perf.spec.ts:1018-1022` (`2d4a631`):** No longer clicks `b12-row-hud`; asserts `b12-row-hud` switch has `aria-checked="false"` while `q1-row-prediction` and `q1-export-trace` are visible and download a valid `.nentrace.json`. Confirmed nothing else in the file changed.
5. **UI strings:** Zero new or changed UI strings (`src/ui/strings/` untouched in `8d91bde..9bf662f`).
6. **1024 pt `?hud=1` Settings shots (`.shots/Q1-recheck1/settings-1024-{light,dark}.png`, both inspected):**
   - Both light and dark shots show the HUD active in the editor behind Settings, `Diagnostics HUD` switch off (`aria-checked="false"`, `52×44 pt`), `Stroke prediction` on (`52×44 pt`), and `Export ink trace` (`167×44 pt`) cleanly rendered below it; `overflowX: false`, axe clean in both themes.

### Checks Run on `9bf662f` (`nice -n 10`, `timeout`, `E2E_PORT=5895`)

| Check | Result |
|---|---|
| `check-changed.sh -b 8d91bde` | **PASS** (Prettier, ESLint `--cache`, 4× incremental `tsc`, `vitest related` 54/54 files, 519/519 tests, 7m 9s) |
| `npx vitest run src/app/keyboard/SettingsRows.test.tsx src/engine/diagnostics/diagnostics.test.ts --maxWorkers=2` | **PASS** (2 files, 29/29 tests, 4.88s) |
| Mutations M1 & M2 in `/tmp/nen-q1r-mut` (deleted after) | **BOTH KILLED** (M1: 2 failed / 15 passed; M2: 2 failed / 10 passed) |
| `npm run build:e2e` | **PASS** (`precache 409 entries (10173.42 KiB)`) |
| `e2e/gestures-hud.spec.ts` (`chromium-landscape`, `--workers=2`) | **PASS** (`5 passed, 1 skipped`, 34.6s) |
| `e2e/b13/settings.spec.ts` (`chromium-landscape`, `--workers=2`) | 6 passed + 1 load-72.6 timeout on unrelated `settings-update-status` (`About renders branding`); single-test rerun **PASS** (`1 passed`, 18.8s) |
| `NEN_PERF=1 e2e/perf/ink-and-app.perf.spec.ts --project=perf-chromium -g 'HUD and Export ink trace'` | **PASS** (`1 passed`, 15.9s) |
| Temporary probe `e2e/__probe__q1r1.spec.ts` (1024 pt `?hud=1` light/dark shots + axe + targets; deleted after) | **PASS** (`1 passed`, 28.2s) |

Out-of-scope items from initial review remain unchanged: Minor #2 (`Open page docs` flag at 14), Nit #4 (`Frame time` label wrap, V1), Nit #5 (pre-existing B12/B13 dark Test Pad, D4d).
