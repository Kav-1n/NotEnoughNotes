# C2b review — typed text in the selection PNG, Copy PNG and drag preview

Date: 2026-12-10 (UTC). Reviewer: Antigravity (Gemini 4 Neon). Branch `Kav-1n/c2b-review` (from `Kav-1n/c2b-text-canvas` at `5f5e12f8`), range `33c6ac3..5f5e12f8` (5 commits, 19 files).
Contract: `/tmp/coordmsg/train12/brief-C2b.md`, `/tmp/coordmsg/train12/handoff-C2b-review-minors.md`, and `docs/notes/C2b.md`.

## VERDICT: PASS

- **Blockers:** 0
- **Majors:** 0
- **Minors:** 1
- **Nits:** 2

All direct gate runs (typecheck, lint, 94 Vitest files / 1,441 tests, `build:e2e`, and all 4 Playwright spec suites across Chromium and WebKit) pass with zero failures and zero retries. Visual fidelity on WebKit matches the editor DOM within 0.52 px at 2× across every text style, alignment, script/emoji, and rotation; Copy stays inside the WebKit user gesture; live tiles draw 0 text pixels (verified by runtime canvas probe); hidden DOM boxes restore cleanly on end, cancel, undo, and `pointercancel`; 10-box preview latency delta is `3 ms` (budget ≤ 50 ms); bundle delta is `+0.00 KB gz` on the main entry (cap `+1.5 KB`); and `git merge-tree` is conflict-free against both `Kav-1n/c2-selection-export` and `Kav-1n/train-13`.

---

## Findings

### Minor

1. **Surviving mutant M5: `renderPage.test.ts` does not catch a DOM item leaking into `canvasItems`.**
   - **Where:** `src/engine/render/renderPage.test.ts:179-208` and `src/engine/render/renderPage.ts:86`.
   - **Evidence:** Mutating `renderPage.ts:86` from `const canvasItems = split?.canvas ?? [];` to `const canvasItems = split ? [...split.canvas, ...split.dom] : [];` survived (`renderPage.test.ts` exited 0) because the test's fake `dom` kind defines only `flatRender` (no `draw` spy) and calls `renderPageToCanvas` without `itemEnv`, so `tileRenderer.renderBase` skips drawing items anyway. Our runtime WebKit live-tile probe confirmed live tiles do not draw text today (`darkPixelsInTiles: 0` across 5 overlapping tile canvases), so this is a test-strength gap rather than a runtime bug.
   - **Fix:** In `src/engine/render/renderPage.test.ts:179-208`, add `draw: vi.fn()` to the fake `dom` kind, pass a minimal `itemEnv` to `renderPageToCanvas`, and assert `expect(draw).not.toHaveBeenCalled()` alongside `flatRender`.

### Nit

2. **Unchecked checkbox outline contrast on WebKit-GTK (`#767676` vs lighter native border).**
   - **Where:** `src/features/text/flat.ts:20,136-146`.
   - **Evidence:** Visually visible in `webkit-landscape-style-blocks.png` (and already documented in `docs/notes/C2b.md` Open Issue 2). The PNG draws a crisp `#767676` outline matching Chrome/iPadOS Safari while WebKit-GTK's native checkbox border is lighter.
   - **Fix:** No action required for C2b; covered by builder follow-up #4 (app-drawn checkbox).

3. **Chromium line-centre rounding up to 1.32 px at 2× on `marks` (all line edges ≤ 1 px).**
   - **Where:** `src/features/text/flat.ts:106-108`.
   - **Evidence:** On `chromium-landscape`, `marks` measured `1.32 px` max centre shift (`blocks` `1.09 px`, `emoji` `1.08 px`, `paragraph-align` `1.01 px`), while all line tops and bottoms stayed within `1 px` at 2×. On `webkit-landscape` (every iPad browser), max centre shift was `≤ 0.52 px` across all 9 style sets. Already documented in `docs/notes/C2b.md` Open Issue 1.
   - **Fix:** Acceptable within the gate (`≤ 1 px` edge shift); no change required.

---

## Check-by-check verification

1. **Fidelity at real size (editor DOM vs PNG, light & dark):**
   - Verified across all 9 style suites on `webkit-landscape` and `chromium-landscape` (`plain`, `bold-italic`, `colours`, `marks` [strike, underline, inline code, link, highlight, hard break], `headings` [H1–H3, body], `blocks` [blockquote, code block, bullets, ordered list, checked/unchecked tasks], `paragraph-align` [5-line wrap, centre, right], `emoji` [emoji, Greek/math, CJK, RTL Hebrew], `rotated`).
   - WebKit max centre shifts at 2×: plain `0.02 px`, bold-italic `0.00 px`, colours `0.02 px`, marks `0.16 px`, headings `0.03 px`, blocks `0.50 px` (all edges ≤ 1 px except WebKit-GTK native unchecked checkbox border), paragraph-align `0.05 px`, emoji `0.02 px`, rotated `0.52 px`. Line counts and line breaks match identically.
   - Light and dark app themes produce byte-identical PNG pixels (`differ: 0`).
   - C2 review nit 3 (`img.decode()` in `e2e/c2-selection-export.spec.ts:583-590`) verified: `webkit-landscape-compare-png.png` now renders both the "On screen" and "PNG export at real size" panels crisply with `"Selected words"` aligned on screen and in the PNG.

2. **The seam & live-tile isolation:**
   - **ADR-0002 §2:** `src/engine/types.ts` adds only `FlatPainter`, `FlatRenderEnv`, and optional `ItemKind.flatRender?`. `npm run lint` (`eslint . --max-warnings 0`, including `nen/import-boundaries`) passed cleanly — zero feature imports in `src/engine/**`.
   - **Live-tile probe (WebKit):** Placed `"LIVE TILE PROBE"` on a Blank page, scanned all 52 `<canvas>` elements (5 overlapping the 249×46 px text host rect), and measured `darkPixelsInTiles: 0`. Live tiles never draw text.
   - **ARCHITECTURE §6.5 amendment text (`docs/notes/C2b.md:67-98`):** Accurate, concise, matches the implemented signatures (`ItemKind.flatRender?`, `FlatRenderEnv`, `FlatPainter`) and `excludeFromTiles` DOM-hiding behaviour.

3. **`renderSelection`, fonts, errors, canvas release & C2 review minor 2:**
   - `src/features/text/flat.ts:17,720-737` awaits `document.fonts.load(font, text)` for each run font with `FLAT_FONT_WAIT_MS = 3000` fallback (tested in `flat.test.ts` and mutant M7).
   - `src/engine/core/engine.ts:874-937` keeps the `MAX_CANVAS_SIDE_PX` (4096 px) limit, error rejections (including synchronous/async `flatRender` rejection so no partial PNG is emitted), and `release()` (`canvas.width = canvas.height = 0`) in `toBlob` / `catch`.
   - **C2 review minor 2 (done):** `buildExportPlan` (`plan.ts:357`) checks `throwIfAborted(signal)` before `readNotebook`; `selectionPng` (`session.ts:195,248`) checks `throwIfAborted(signal)` right after `request.renderSelection(...)` and before `canvasBlob(canvas)` (tested in `plan.test.ts` and `selectionExport.test.ts`, and mutant M6 killed).
   - **C2 review minor 1 (deferred):** Properly documented as deferred in `docs/notes/C2b.md` with rationale and follow-up #1.

4. **Copy on WebKit & Chromium:**
   - `src/engine/selection/clipboard.ts` is unchanged and passes the unsettled PNG promise synchronously into `ClipboardItem` inside the click handler.
   - E2E confirmed `inGestureTask: true`, `event: "click"`, `activation: true`, `types: ["image/png", "text/html"]`, with real clipboard write on WebKit and non-empty text pixels (`text dark px 1222`) in the PNG.

5. **Move, resize, rotate & 10-box timing:**
   - `src/engine/core/pageView.ts:73-76,93,175-180,197-202` hides excluded DOM hosts (`visibility: hidden`, including newly mounted hosts while excluded) without repainting live tiles (`tileBounds` returns `undefined` for `layer === 'dom'`).
   - WebKit drag preview shot (`webkit-landscape-drag-preview.png`) shows `"Moving words"` inside the preview with zero left-behind or doubled text.
   - WebKit transform-restore probe verified `duringMove: hidden`, and `visible` (`style.visibility === ""`) after `end` (drop), `history.undo`, `Escape` cancel, and `pointercancel`.
   - WebKit 10-box timing (`e2e/c2b-text-canvas.spec.ts`): ink only median `466 ms`, ink + 10 text boxes median `435 ms`, median pair delta **`3 ms`** (within 50 ms budget).

6. **Bundle:**
   - `node scripts/bundle-report.ts --base 33c6ac3`:
     - **Main entry (initial JS):** `194.2 KB -> 194.2 KB (+0.00 KB real)` (cap: `+1.5 KB gz`).
     - **Editor route chunk set:** `226.7 KB -> 230.9 KB (+4.2 KB gz)` (within 250 KB budget; `area:src/features/text` is 14.6 KB gz).
     - Lucide icons in initial set: `61 -> 61`; no new package or icon.

7. **Merges (`git merge-tree --write-tree`):**
   - `5f5e12f8` vs `refs/heads/Kav-1n/c2-selection-export` (`293bfa3`): `aff4078d29fd7c5d3100b139c87b1f2a17a2423f` — **0 conflicts**.
   - `5f5e12f8` vs `refs/heads/Kav-1n/train-13`: `7697d2abfbf4a20da3f7bf39e1cbfcbc94440cde` — **0 conflicts**.

---

## Commands run and results

All runs used `. scripts/env.sh`, `nice -n 10`, port 5933, `dbus-run-session`, and `--workers=2` max (one spec file per command).

| Command | Result |
|---|---|
| `npm run typecheck` | PASS (All 4 TypeScript projects passed) |
| `npm run lint` | PASS (`eslint . --max-warnings 0`, 0 warnings/errors) |
| `npx vitest run src/engine src/features/text src/features/export --maxWorkers=2` | PASS (94 files, 1,441 tests passed in 57.48 s) |
| `node scripts/bundle-report.ts --base 33c6ac3` | PASS (`+0.00 KB real` main entry; editor `226.7 -> 230.9 KB`) |
| `npm run build:e2e` | PASS (3,060 modules, 3.18 s) |
| `SHOTS=1 NEN_TASK=C2b-review npx playwright test e2e/c2b-text-canvas.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2` | PASS (8 passed, 4 skipped in 1.1 m) |
| `SHOTS=1 NEN_TASK=C2b-review npx playwright test e2e/c2-selection-export.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2` | PASS (12 passed, 6 skipped in 1.9 m; PNG text row passes) |
| `npx playwright test e2e/b3s-selection.spec.ts --project=webkit-landscape --workers=2` | PASS (6 passed in 18.3 s) |
| `npx playwright test e2e/b5-text.spec.ts --project=webkit-landscape --workers=2` | PASS (12 passed in 36.9 s) |
| Fail-first (unit) on `33c6ac3` in `/tmp/c2b-rev-base` (5 new/changed test files) | 5/5 files failed (7 failed / 65 passed + `flat.test.ts` import failure) |
| Live-tile canvas probe + transform-restore probe on `webkit-landscape` in `/tmp/c2b-rev-mut` | PASS (`darkPixelsInTiles: 0`; hidden during move, visible after end/undo/cancel/`pointercancel`) |

All `/tmp/c2b-*` copies were deleted after running.

---

## Mutation table (`/tmp/c2b-rev-mut`)

| # | Mutant | File | Result | Caught by |
|---|---|---|---|---|
| M1 | No await before encode (skip `flatRender` prepares) | `src/engine/core/engine.ts` | **KILLED** | `engine.test.ts` (2 failed) |
| M2 | No hide on `excludeFromTiles` | `src/engine/core/pageView.ts` | **KILLED** | `engine.test.ts` (1 failed) |
| M3 | No restore on exclusion end / cancel | `src/engine/core/pageView.ts` | **KILLED** | `engine.test.ts` (1 failed) |
| M4 | DOM exclusion repaints live tiles (`tileBounds` includes `dom`) | `src/engine/core/pageView.ts` | **KILLED** | `engine.test.ts` (1 failed) |
| M5 | Include `split.dom` in `canvasItems` in `renderPageToCanvas` | `src/engine/render/renderPage.ts` | **SURVIVED** | Minor #1 (`renderPage.test.ts` fake kind has no `draw` spy / no `itemEnv`) |
| M6 | Cancel during PNG render does not stop before decode/encode (minor 2) | `src/features/export/session.ts` | **KILLED** | `selectionExport.test.ts` (1 failed) |
| M7 | Skip waiting for run fonts (`loadFonts`) in `flat.ts` | `src/features/text/flat.ts` | **KILLED** | `flat.test.ts` (4 failed) |

---

## Screenshots taken and inspected (`.shots/C2b-review/`, untracked)

- `webkit-landscape-style-{plain,bold-italic,colours,marks,headings,blocks,paragraph-align,emoji,rotated}.png`: inspected side by side; font family, weight, style, colour, marks, headings, lists, checklists, wrapped paragraph, centre/right alignment, emoji/CJK/Hebrew fallback, and rotation all match the editor DOM at 2×.
- `webkit-landscape-drag-preview.png`: mid-drag preview shows ink and `"Moving words"` inside the selection frame with zero text left behind and no doubling.
- `webkit-landscape-compare-png.png`: both "On screen" and "PNG export at real size" panels render cleanly (nit 3 fixed) and `"Selected words"` sits at the exact on-screen position.
- Full set also captured for `chromium-landscape` and `webkit-portrait` (`style-*`, `drag-preview`, `dark-theme-selection`, `compare-*`, `sheet-*`, `ready-*`).
