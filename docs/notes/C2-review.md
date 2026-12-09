# C2 review — selection export as PNG, SVG or PDF

Date: 2026-12-09 (UTC). Reviewer: Antigravity (Gemini 4 Neon). Branch `Kav-1n/c2-selection-export`, range `d57f646..33c6ac3`.
Spec: `docs/task-specs/C2.md` (rulings 1–13 win over the body), brief `/tmp/coordmsg/train12/brief-C2.md`, builder note `docs/notes/C2.md`.

## VERDICT: PASS

- **Blockers:** 0
- **Majors:** 0
- **Minors:** 2
- **Nits:** 3

C2 meets every ruling, security requirement (S1), iPad Safari sharing constraint, cap/cancel contract, layout/accessibility requirement (1180–320 pt, 100 % and 200 % text), bundle budget (+0.00 KB gz library entry, +3.98 / 4.00 KB gz lazy export chunks), and scope rule. All 8 required mutants are killed, fail-first is verified on `d57f646` for both unit and E2E tests, and `git merge-tree --write-tree` is conflict-free against all 5 target branches.

*(Note: the missing typed text in the selection PNG is a pre-existing engine seam gap in `SelectionApi.renderSelection` governed by coordinator decision A (`msg_c1c1444181c0`) and tracked by the expected-fail E2E row until follow-up C2b lands before release; it is therefore not graded as a C2 defect.)*

---

## Findings

### Minor

1. **PNG export stalls the main thread briefly (~134 ms on 512 strokes) because `renderSelection` is synchronous full-page canvas work.**
   - **Where:** `src/features/export/session.ts:181-249` (calling `SelectionApi.renderSelection` at `src/engine/core/engine.ts:861`).
   - **Evidence:** In Chromium on a 512-stroke selection, SVG (`elapsed=1022 ms`, `maxLongTask=0 ms`, `maxRafGap=33 ms`) and PDF (`elapsed=990 ms`, `maxLongTask=0 ms`, `maxRafGap=33 ms`) had zero main-thread long tasks, whereas PNG produced one `134 ms` long task (`maxRafGap=150 ms`, `elapsed=628 ms`). This is inherited from the engine's `renderSelection` seam (not on C2's paths) and also relates to builder Open Issue 2 (full-page 2× render rather than crop-only).
   - **Fix:** In follow-up C2b (which already edits `renderSelection` to draw typed text), restrict `renderSelection` to the crop rect and/or yield/chunk large stroke lists or offload to `OffscreenCanvas` where available.

2. **Cancel during an in-flight PNG `renderSelection` still completes bitmap decode and canvas encode before aborting.**
   - **Where:** `src/features/export/session.ts:191-244` and `src/features/export/plan.ts:449-461`.
   - **Evidence:** `selectionPng` awaits `request.renderSelection(...)`, decodes the `ImageBitmap`, composites onto a canvas, and calls `canvasBlob(canvas)` without checking `signal.aborted` until `exportSelection` line 318 (`throwIfAborted(signal)`). Similarly, `buildExportPlan` opens and releases the notebook doc at `plan.ts:449` before its first `throwIfAborted(signal)` at `plan.ts:461`. Neither leaks resources (`finally` closes `art` and zeroes canvas; `ExportSheet` ignores late results when `signal.aborted`), but work continues briefly after Cancel.
   - **Fix:** Call `throwIfAborted(signal)` at the start of `buildExportPlan` (before `readNotebook`) and in `selectionPng` right after `request.renderSelection(...)` and before `canvasBlob(canvas)`.

### Nit

3. **WebKit `compareShot` helper in the E2E spec can capture a blank "On screen" panel due to missing `img.decode()`.**
   - **Where:** `e2e/c2-selection-export.spec.ts:583-590`.
   - **Evidence:** `compareShot` waits only for `img.complete && img.naturalWidth > 0`. In `webkit-landscape-compare-png.png` and `webkit-landscape-compare-svg.png` captured during review, the left "On screen" data-URI image rendered blank while the right exported panel rendered. Calling `await img.decode()` on every `<img>` in the review fidelity probe fixed this 100 % of the time in WebKit.
   - **Fix:** Replace the `waitForFunction` check in `compareShot` with `await viewer.evaluate(() => Promise.all(Array.from(document.images, (img) => img.decode())))`.

4. **Worker-side `SAFE_LINK` permits `tel:` while typed-text `isSafeLinkHref` allows only `http:`, `https:`, and `mailto:`.**
   - **Where:** `src/features/export/pdf/text.ts:23` (imported by `src/features/export/svg/build.ts:32,246`) vs `src/features/text/link.ts:2` (used by `src/features/export/plan.ts:275`).
   - **Evidence:** `plan.ts:275` strips everything outside `http:`, `https:`, and `mailto:` via `isSafeLinkHref`, so no `tel:` link from typed text ever reaches the worker in normal execution. `SAFE_LINK` is inherited from B7 (`pdf/text.ts`) and matches `src/features/pdf/links.ts`.
   - **Fix:** No action required for C2; if the worker should mirror `isSafeLinkHref` strictly for typed text, align the regex in a future cleanup.

5. **PNG export reads selected photo and font bytes in `buildExportPlan` even though `selectionPng` does not draw them.**
   - **Where:** `src/features/export/plan.ts:539-548, 612-635` and `src/features/export/session.ts:280-307`.
   - **Evidence:** Already documented as builder Open Issue 3. Bounded by the 100-item / 50 MB / 30 s caps and keeps one shared plan path within the +4.0 KB gz lazy-chunk budget.
   - **Fix:** Optional future optimisation (skip font loading when `format === 'png'`).

---

## Check-by-check verification

### 1. Exported file fidelity & HF4a compatibility
- **Shared ink outline code & fill rule:** `src/features/export/svg/build.ts:194` calls B7's `strokePaint(stroke, true)` (`src/features/export/pdf/strokes.ts:106`), which calls `outlineStroke(stroke)` (`@/ink`) and `writeOutlinePath` (`src/features/export/pdf/paths.ts:607`) using `traceOutline` / `flattenContour` on `outline.points`. SVG `<path>` omits `fill-rule` and therefore uses SVG's default `nonzero`, matching `OUTLINE_FILL_RULE = 'nonzero'` (`src/ink/outline.ts:54`). Because `Kav-1n/ipad-hotfix-4a` modifies `src/ink/core.ts` and `src/ink/freehand/outline.ts` (under `outlineStroke`), both SVG and PDF selection exports automatically pick up HF4a without edits to `src/features/export/`. Pencil uses `bodyOnly: true` (solid soft stroke, owner decision R9 from merged B7).
- **Content & z-order (ADR-0002 §6):** Verified in `svg/build.ts` and unit tests (`svg/build.test.ts`, 26 tests): paper surface → PDF/custom/template background (only when `includeLines`) → divider → cropped/rotated images (`validCrop`, `<clipPath>`, `frameMat`) → highlighters in one isolated group (`<g opacity="..." style="isolation:isolate;mix-blend-mode:...">`, `multiply` α `0.48` light / `screen` α `0.42` dark) → non-highlighter strokes (ballpoint, fountain, fineliner, pencil, shapes, study tape with stored alpha `0x4D` = `0.302` revealed / `1` covered) → typed text (`@font-face` WOFF `data:font/woff`, `drawRun` line boxes, markers, underline/strike/highlight, safe links).
- **Real-size visual comparison (WebKit, every item kind: ballpoint, fountain, pencil, overlapping highlighters, study tape, typed text, image):**
  - **Light paper (`277,920 px`, RGB delta > 24):**
    - `fidelity-light-png.png`: **10,740 px (3.86 %)** — ink, overlapping highlighters, pencil, study tape, and image match on-screen; difference is the missing typed text (known Open Issue 1 / C2b).
    - `fidelity-light-svg.png`: **12,629 px (4.54 %)** — all 7 kinds present, overlapping highlighters flatten cleanly with zero double-darkening; difference is almost entirely B7's inherited ~10 pt lower text baseline (Open Issue 5, unchanged from `d57f646`).
    - `fidelity-light-pdf.png`: **15,621 px (5.62 %)** — matches SVG closely (same B7 text baseline offset + pdf.js anti-aliasing).
  - **Dark paper — Night Slate (`277,920 px`, RGB delta > 24):**
    - `fidelity-dark-png.png`: **221,240 px (79.61 %)** — expected: PNG always uses print look (white paper + light-paper ink, ruling 4).
    - `fidelity-dark-svg.png`: **12,699 px (4.57 %)** — Night Slate paper, adapted light ink, `screen` α `0.42` highlighters behind ink with no double-brightening, lavender `#BCA5F2` study tape, image, and white text all match on-screen (same B7 text baseline offset).
    - `fidelity-dark-pdf.png`: **16,871 px (6.07 %)** — matches dark SVG and on-screen.

### 2. Security (S1)
- `src/features/export/svg/hostile.test.ts` (3/3 passed): closing tags, `<script>`, `<foreignObject>`, `onload=`, `javascript:` links, and hostile title (`../../<script>:\u0000\u202e`) produce well-formed XML with zero disallowed tags, `on*` attributes, or external references, and a safe filename.
- `src/features/export/svg/escape.ts`: strips XML-illegal control chars, escapes `& < > " '`, and allowlists only `image/png`, `image/jpeg`, `font/woff` in `dataUri`. Doc comment rewording granted by coordinator is clean.
- S1 exemption in `src/test/security/content-and-paste.test.ts:1475-1561`: pinned to exact file `src/features/export/svg/mimeType.ts` and exact line `export const SVG_MIME_TYPE = 'image/svg+xml';`, proven by its unit test and mutant M8. `grep` confirms `mimeType.ts` is imported only by `src/features/export/session.ts:26` (output `Blob` type) and `src/features/export/selectionExport.test.ts:39` — never in any accept list, picker, or paste filter.

### 3. iPad Safari sharing
- Two-step flow (`ExportSheet.tsx:324-363`): Step 1 prepares the file; Step 2 calls `bridge.share(data)` synchronously inside the *Share…* tap handler, and `src/platform/web.ts:369-394` calls `win.navigator.share` before any `await` (preserving Safari transient user activation).
- `canShareFiles(shareFiles)` checks `navigator.canShare({ files })` (`ExportSheet.tsx:81-88, 332`). When false or after refusal, *Share…* is hidden and *Save to Files* becomes the primary pill CTA.
- **Refused share UX:** If `navigator.share` returns `'unsupported'` or rejects with a non-`AbortError`, `setShareRefused(true)` hides *Share…* and promotes *Save to Files* to primary while keeping the ready card open (no error alert). If the user dismisses the iPadOS Share Sheet (`AbortError` → `'cancelled'`), step 2 stays open with both buttons available.
- MIME types verified: `image/png`, `image/svg+xml`, `application/pdf`, preserved on `File` construction (`ExportSheet.tsx:328`).
- Object URLs: created only in `src/platform/web.ts:397` (`saveFile`) and revoked via `setTimeout(..., 0)` (`web.ts:406-408`).

### 4. Caps, cancel and failure
- Count caps (5,000 strokes, 100 items) throw `ExportCapError` before opening the notebook (`plan.ts:359-363`); byte cap (50 MB) throws before `arrayBuffer()` / stroke packing (`plan.ts:366-370, 398, 422, 519, 632`); 30 s deadline rejects and aborts `controller`, terminating the worker (`session.ts:271-277`, `client.ts:366`).
- Cancel during preparation aborts `signal`, terminates the worker, ignores late results (`ExportSheet.tsx:254, 309`), and returns to `'choose'` with choices intact.
- Failed render displays `export.failed` (`role="alert"`); missing image blob increments `skipped` and shows `skippedNote` on `ReadyCard`.
- Main-thread stall measured on 512 strokes (Chromium): SVG `0 ms` long task (`maxRafGap=33 ms`), PDF `0 ms` (`maxRafGap=33 ms`), PNG `134 ms` (`maxRafGap=150 ms`, Minor #1).

### 5. The sheet
- PNG preselected, Appearance hidden for PNG (always print look), `includeLines` off by default in selection mode only (whole-notebook defaults unchanged), subtitle *Selected items*, page range hidden in selection mode.
- Verified at **1180, 820, 507, and 320 pt**, **light and dark**, at **100 % and 200 % text** (`documentElement.style.fontSize = '200%'`):
  - Zero horizontal overflow at all 8 width×theme combinations at 200 % text (`scrollWidth === clientWidth`: 598, 598, 465, 278 px).
  - Every interactive target ≥ 44×44 pt (`smallTargets=[]` at all 8 combinations).
  - `role="radiogroup"` / `role="radio"` on both Format (`SegmentedControl`) and Appearance (`StyleCards`); `role="status"` polite live region for progress and ready card; `role="alert"` for errors.
  - Focus moves inside the dialog on open (`focusInside=true`) and returns to `BUTTON:More selection actions` on Escape (`focusAfter=BUTTON:More selection actions`).
  - axe clean in light and dark across landscape, portrait, Split View, and 320 pt.

### 6. Bundle (ruling 11)
- Verified from ticket 162 log (`~/.local/state/NotEnoughNotes/ci-logs/c2-selection-export-20261209-215127.log`, `C2_BUNDLE_EXIT 0`):
  - Initial JS (library entry): `194.3 KB -> 194.3 KB (-0.00 KB real)` (cap: `+0.0 KB gz`).
  - Lazy export + worker chunks (builder table): `+3.98 KB gz` (4,073 B of 4,096 B cap).
  - Editor route: `226.5 -> 226.8 KB` (budget: 250 KB); Lucide icons `61 -> 61`; nothing new imported eagerly.

### 7. Scope, merges, and V1 baselines
- `git diff --stat d57f646 33c6ac3`: 37 files, all within allowed paths and coordinator grants (`src/workers/export.ts`, `src/test/security/content-and-paste.test.ts`, `docs/design/ia.md` §8, `src/features/export/svg/escape.ts` doc comment). Strings added only inside `// region C2 … // endregion C2` in `src/ui/strings/editor.ts`. No new npm dependencies, no second PDF library, no secrets, no files > 1 MB.
- `git merge-tree --write-tree` against all 5 target branches (zero conflicts):
  - `refs/heads/Kav-1n/train-12` → `2b2104e0c65323b03813b1e16da78462de66a5ac` (clean)
  - `refs/heads/Kav-1n/v1-visual` → `6a3aa42cf6ddb9993c8c7e6b81020be4d5a638de` (clean)
  - `refs/heads/Kav-1n/c8-tool-lock` → `ad32702ae9d3c5832df52a4c910a1b187dc4e4ad` (clean)
  - `refs/heads/Kav-1n/release-hf4` → `1e097a7565cf124ce08c7d669294d46f6950ffd5` (clean)
  - `refs/heads/Kav-1n/ipad-hotfix-4a` → `45af8c3550a8e502f94b84f024d411af422398f5` (clean)
- **V1 baselines moved:** none (`e2e/v1-visual-baselines.spec.ts` has no Export-sheet baseline, and `selection-action-bar-light-webkit-landscape.png` does not open the More menu).

---

## Commands run and results

Builder gate log inspected: ticket 162 (`~/.local/state/NotEnoughNotes/ci-logs/c2-selection-export-20261209-215127.log`, `CI_SLOT_EXIT 0`, 134 passed, 43 skipped, `C2_BUNDLE_EXIT 0`).

| Command | Result |
|---|---|
| `nice -n 10 /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b d57f646 -V` | PASS (24 s; Prettier, ESLint `--cache`, 4× `tsc --incremental`) |
| `nice -n 10 npx vitest run --maxWorkers=2 <13 C2 unit + S1 files>` | PASS (13 files, 257 tests in 7.94 s) |
| `nice -n 10 npm run build:e2e` | PASS (3,058 modules, 2.04 s) |
| `E2E_PORT=5933 E2E_WORKERS=2 SHOTS=1 NEN_TASK=C2-review nice -n 10 dbus-run-session -- npx playwright test e2e/c2-selection-export.spec.ts --project=chromium-landscape --workers=2` | PASS (6 passed incl. 1 expected-fail C2b row, 36.6 s) |
| Same, `--project=webkit-landscape` | PASS (3 passed, 3 skipped, 43.9 s) |
| Same, `--project=webkit-portrait` | PASS (3 passed, 3 skipped, 48.8 s) |
| Same, `--project=webkit-split` | PASS (1 passed, 33.3 s) |
| Same, `--project=webkit-slim` | PASS (1 passed, 30.3 s) |
| Fail-first (unit) on `d57f646` in `/tmp/c2-rev-base` (`npx vitest run --maxWorkers=2 <13 files>`) | 12 failed / 1 passed (`filename.test.ts` is type-only); 27 failed / 194 passed + 3 import failures |
| Fail-first (E2E) on `d57f646` in `/tmp/c2-rev-base` (`--project=chromium-landscape -g "lasso ink, text and an image" --workers=1`) | Failed (exit 124: *Share as image* menu item absent on base) |
| Visual fidelity probe (WebKit, all item kinds, light & dark paper) in `/tmp/c2-review-probe` | PASS (26.2 s; pixel counts above) |
| 200 % text & focus-return probe (WebKit, 1180/820/507/320 pt, light & dark) in `/tmp/c2-review-probe` | PASS (19.2 s; 0 overflow, 0 small targets, focus in & out verified) |
| Large-selection stall probe (Chromium, 512 strokes) in `/tmp/c2-review-probe` | PASS (13.3 s; SVG 0 ms, PDF 0 ms, PNG 134 ms) |

All `/tmp/c2-*` copies were deleted after running.

---

## Mutation table (`/tmp/c2-rev-mut`)

| # | Mutant | File | Result | Caught by |
|---|---|---|---|---|
| M1 | Drop 12 pt margin (`SELECTION_EXPORT_MARGIN_PT = 0`) | `src/features/export/protocol.ts` | **KILLED** | `plan.test.ts`, `svg/build.test.ts` (8 failed) |
| M2 | Let one external `href` through (`<image href="https://evil.example/x.png"/>`) | `src/features/export/svg/build.ts` | **KILLED** | `svg/hostile.test.ts` (1 failed) |
| M3 | Skip XML escaping in text (`${value}` instead of `${escapeXml(value)}`) | `src/features/export/svg/build.ts` | **KILLED** | `svg/hostile.test.ts` (2 failed) |
| M4 | Ignore stroke cap (remove `MAX_SELECTION_EXPORT_STROKES` check) | `src/features/export/plan.ts` | **KILLED** | `plan.test.ts` (1 failed) |
| M5 | Draw highlighter outside its blend group (`body += highlights`) | `src/features/export/svg/build.ts` | **KILLED** | `svg/build.test.ts` (2 failed) |
| M6 | Write PDF `/MediaBox` uncropped (`doc.addPage([page.width, page.height])`) | `src/features/export/pdf/build.ts` | **KILLED** | `pdf/build.test.ts` (1 failed) |
| M7 | Remove `canShareFiles` check in `ExportSheet.tsx` | `src/features/export/ui/ExportSheet.tsx` | **KILLED** | `ExportSheet.test.tsx` (1 failed) |
| M8 | Widen S1 exemption to whole `src/features/export/` folder | `src/test/security/content-and-paste.test.ts` | **KILLED** | `content-and-paste.test.ts` (1 failed) |

---

## Screenshots taken and inspected (`.shots/C2-review/`, untracked)

- **Export sheet & states (from C2 E2E across 5 projects):** `chromium-landscape-{sheet-png,sheet-svg,sheet-pdf,ready,too-large,failed}-{light,dark}.png`, `webkit-{landscape,portrait,split,slim}-{sheet-png,sheet-svg,sheet-pdf,ready}-{light,dark}.png`, `{chromium-landscape,webkit-landscape,webkit-portrait}-compare-{png,svg,pdf}.png`.
- **200 % text layout (review probe):** `sheet-200pct-{1180,820,507,320}-{light,dark}.png` — verified clean wrapping, zero overflow, and 44 pt targets at all widths.
- **Full-kind real-size fidelity crops (review probe, WebKit):** `fidelity-{light,dark}-{png,svg,pdf}.png` — inspected side by side; confirmed ink, overlapping highlighter blend (light multiply / dark screen), pencil, study tape, image, and dark-paper adaptation.
