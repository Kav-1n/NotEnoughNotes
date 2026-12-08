VERDICT: FIX NEEDED

## Review header

- **Branch / head reviewed:** `Kav-1n/b7-pdf` at `80c807e` (`docs(notes): B7 hand-off`; code head `a712bb1`).
- **Base:** `0eabeb192afd7d17870852904887d2a25a12c4c2` (`git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`, merge train 7 — matches expected).
- **Initial `git status --short`:** clean (0 uncommitted or untracked files).
- **Ancestors & merges:** `4447ad2` (train 6) and `5e90a00` (`Kav-1n/b4-pages`) are ancestors of HEAD. All four merges since base (`53ba381` ← `9a66111`, `9a1970a` ← `5e90a00`, `139bbb2` ← `4447ad2`, `8d9ebc4` ← `0eabeb1`) have second parents on `Kav1n/feat-notenoughnotes-ipad-app`.
- **Composition vs `Kav1n/train-9-stage`:** `git merge-tree --write-tree --name-only Kav1n/train-9-stage HEAD` conflicts **only** in `src/features/README.md` (expected; coordinator resolves at train 9 merge). `src/app/compose.ts`, `src/app/editor/installs.ts`, `src/app/editor/toolbarItems.ts`, and `src/ui/strings/editor.ts` auto-merge cleanly.
- **String keys added:** **30 keys** in `src/ui/strings/editor.ts` (`// region B7`), each with `// src:`, `en.ts` untouched (R6). No B7 test narrows or reads properties on `ToastInput` or `StringKey` unions (no TS2590 risk like `8264ff1`).
- **Trees used:** All builds (`dist/`, `dist-e2e/`), unit tests, and Playwright runs executed in the clean worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/b7-pdf` (`80c807e`); coverage ran in the HEAD snapshot `/tmp/nen-b7r/tree`; E2E mutant builds went to `/tmp/nen-b7r/dist-e2e-mut`.
- **B11w compatibility check against `Kav1n/train-9-stage`:**
  - `src/app/sync/extensions.ts` exposes `registerPdfBackupExporter(value: PdfBackupExporter)` where `PdfBackupExporter = () => void | Promise<void>` — matches B7's `exportPdfBackups()` in `src/features/export/boot.ts`.
  - `src/app/sync/lateRequestBlob.ts` exposes `createLateRequestBlob(() => services.sync)` returning `(sha256, priority) => Promise<Blob>` and rejecting with `BlobUnavailableError('signedOut')` — matches B7's `RequestBlob` and structural `BlobUnavailableError` reader.
  - `src/sync/engine/types.ts` exposes `SyncStatus.account: { readonly email: string } | null` and `SyncHandle.writeExport(notebookId: string, title: string, pdf: Blob): Promise<void>` — matches B7's `WriteExport` and the author's proposed compose snippet in `docs/notes/B7.md` open issue 1. No API mismatch for the fix round.
- **B10 seam check against `Kav-1n/b10-search:src/features/search/sources.ts`:** Exact match. Key `['pdfText', blobHash, String(pageIndex)]`, value `{ v: 1, pageIndex, size: { w, h }, items: [{ str, box: { x, y, w, h }, dir, eol }] }`, `BroadcastChannel('nen-derived')` message `{ type: 'pdfText', blobHash, pageIndex }` posted after the `derived` IDB transaction commits (`src/features/pdf/text.ts:233-241`). Neither side imports the other.

---

## CI and light verification runs

### Author's recorded runs (`docs/notes/B7.md`)

- Full CI: **replaced by the train 9 CI (coordinator)** (not a finding).
- `a712bb1`: unit suite (74 files, 745 tests, exit 0), prettier/eslint/tsc (exit 0), `csp.test.ts` (6/6), coverage via `ci-slot.sh` (ticket 191: `pdf` 92.4% lines / 84.1% branches; `export` 96.4% lines / 86.1% branches), `build:e2e` (exit 0), `b7-pdf.spec.ts` `chromium-landscape` (18 passed, 1 skipped), `webkit-landscape` filtered (4 passed), `webkit-split` `@layout` (1 passed), `b4-pages.spec.ts` `chromium-landscape` (11 passed).
- `fb71128`: `build && check:dist && check:bundle` (PASS: initial 185.4 KB, editor 182.4 KB, precache 9.02 MB), `bundle-report` (+817 B gz initial, +19,796 B gz editor).
- `79281ec`: `pdfExport.bench.ts` (median CPU 2,841 ms, wall 3,346 ms).

### Reviewer's light runs on `80c807e`

| Command | Exit | Tail / Result |
|---|---|---|
| `timeout 900 npm run typecheck` | 0 | `All 4 TypeScript projects passed.` |
| `timeout 900 npm run lint` | 0 | `eslint . --max-warnings 0` clean |
| `timeout 600 npx prettier --check --ignore-unknown <124 changed files>` | 0 | `All matched files use Prettier code style!` |
| `timeout 1800 npx vitest run --maxWorkers=2 src/features/pdf src/features/export src/features/templates src/app/editor src/app/shell.test.tsx src/ui/strings scripts/catalogue-guards.test.ts` | 0 | `Test Files 74 passed (74) / Tests 745 passed (745)` in 39.39s |
| `timeout 900 npm run build && npm run check:dist && npm run check:bundle` | 0 | `check:dist passed (291 files checked; CSP verified in index.html)`; `check:bundle`: Initial 185.4 KB (PASS), Editor 182.4 KB (PASS), Precache 9.02 MB (287 files, PASS) |
| `timeout 300 npx vitest run --maxWorkers=2 src/features/pdf/csp.test.ts` (with `dist/`) | 0 | `Test Files 1 passed (1) / Tests 6 passed (6)` in 384ms |
| `timeout 2400 node scripts/bundle-report.ts --base 0eabeb1 --head HEAD --out /tmp/nen-b7r/bundle` | 0 | `Initial JS gzip: 184.6 KB -> 185.4 KB (+0.79 KB real); editor: 163.1 -> 182.4 KB`; Lucide icons `61 -> 61` |
| `timeout 900 npm run build:e2e` | 0 | `built in 1.70s`, precache 309 entries (9,270.87 KiB) |
| `timeout 1800 npx playwright test e2e/b7-pdf.spec.ts --project chromium-landscape` | 0 | `18 passed, 1 skipped` (52.2s, load 12.34). Both `[B7] CSP routed` and `[B7] CSP fonts routed` list `pdf.worker.min-D1ZGPCaH.js` and `export-CSnG605X.js`. |
| `timeout 2400 nice -n 10 npx playwright test e2e/b7-pdf.spec.ts --project webkit-landscape` | 0 | `4 passed, 15 skipped` (16.8s, load 20.42) |
| `timeout 1200 npx playwright test e2e/b4-pages.spec.ts --project chromium-landscape` | 0 | `11 passed` (43.5s, load 20.25) |
| `timeout 1800 nice -n 10 npx vitest bench --run src/features/export/pdfExport.bench.ts --project "node*"` | 0 | `1 passed` (24.12s, load 17.85); median CPU **2,663 ms**, wall **2,388 ms** (≤ 5,000 ms) |
| Coverage via `ci-slot.sh -p 5889 -r /tmp/nen-b7r/tree` (ticket 201) | 0 | `39 passed (39) / 405 passed (405)` in 69.37s; All files: **93.93% lines / 85.06% branches** (`export` 96.5%/91.82%, `export/pdf` 95.14%/78.22%, `export/ui` 100%/89.23%; `pdf` 92.5%/85.13%, `pdf/ui` 57.44%/42.1% — both folders well above 75%/65%) |

**Protected files & allowed paths check:**
- `git diff --stat 0eabeb1...HEAD` on `package.json`, `package-lock.json`, `vite.config.ts`, `scripts/csp.ts`, `src/ui/strings/en.ts`, `src/app/services/createAppServices.ts`, `src/features/export/index.ts`, `src/features/export/backup`, `src/features/export/nen`, `src/{engine,ink,model,storage,sync,platform}`, `src/app/{library,sync,settings,keyboard}`, `src/app/services/types.ts`, `src/app/services/device/keys.ts`, `src/test/services.ts`, `src/app/slots/index.tsx`: **empty (0 changes)**.
- `src/features/templates/` diff: strictly R5a (`index.ts`), R5b (`boot.ts`, `thumbnails.ts`, `thumbnails.installs.test.ts`), and R5c (`ui/PageNavigator.tsx`, `ui/PagesUi.test.tsx`).
- Fixtures in `e2e/fixtures/pdf/`: `corrupt.pdf` (84 B), `fonts.pdf` (4.5 KB), `hundred.pdf` (46 KB), `links.pdf` (3.4 KB), `locked.pdf` (1.8 KB) — all well under 1 MB, own work generated by `generate.mjs`.

---

## Probe table

| Property | Probe | Expected | Actual | Result |
|---|---|---|---|---|
| Export never changes notebook (unit) | `__probe__immut.test.ts`: snapshot `exportState`, library entry, blob keys, `subscribeCommitted`; run full, custom, Print-friendly (`includeLines: false`), Cancel, worker error, and `runPdfBackups` | 0 commits; identical `exportState`, library entry, blobs; trashed notebook skipped; installs released; all workers terminated | 0 commits; all snapshots equal; trashed notebook skipped; `installsReleased=true`; all workers terminated | **OK** |
| Export never changes notebook (browser) | `/tmp/nen-b7r/probe.spec.ts` on `chromium-landscape`: compare IDB `ops` count before and after 300-page Prepare | `opsAfter === opsBefore` | `opsBefore=14`, `opsAfter=14` | **OK** |
| Import safety: bad/refused/cancelled files | `__probe__review.test.ts`: spies on `blobStore.put`, `docStore.open`, `library.notebooks.create` with `corrupt.pdf`, truncated `hundred.pdf` (40%), generated 2,001-page PDF, cancelled password prompt | 0 writes; 0 library entries; `host.error` set for invalid/oversized | 0 calls to `put`, `open`, `create`; 0 notebooks | **OK** |
| Orphan doc & blob GC after failed import | `__probe__orphan.test.ts`: fail storage after batch 1 (25/100 pages of `hundred.pdf`), flush, then run `runBlobGc` +30 days in the future | No orphan `nb:` doc that pins its blob or can be re-linked as a partial notebook | `nb:Ppm9EAprSU1L130U` remains with 25 pages; `blobsBefore=1, blobsAfter=1` (GC cannot collect); B11 `relinkOrphans` (`src/sync/engine/purge.ts:507`) would publish it after 24h | **DEFECT (Major #1)** |
| Passwords never persisted/logged | `__probe__review2.test.ts`: unlock `locked.pdf`, dump all 11 `STORE_NAMES` IDB stores + spy all `console.*` | `LOCKED_PASSWORD` absent from every IDB store and console | Absent from all 11 stores and console; E2E confirms reload asks again | **OK** |
| Hostile link URLs | `__probe__review.test.ts` on generated `/tmp/nen-b7r/pdfs/hostile-links.pdf` (`javascript:`, `  JaVaScRiPt:`, `data:`, `file:`, `vbscript:`, `  DATA:`, `https://safe.example.com/ok`) | Only `https://safe.example.com/ok` extracted | `[{"kind":"url","href":"https://safe.example.com/ok"}]` | **OK** |
| Crop pixel probe | `/tmp/nen-b7r/probe.spec.ts`: 3-band red/green/blue PNG cropped to middle green band (`x: 0.35, w: 0.3`), exported, re-imported & sampled | Only green pixels inside frame; 0 red, 0 blue | `{"red":0,"green":179743,"blue":0}` | **OK** |
| R6 strings from fresh Library | `/tmp/nen-b7r/probe.spec.ts`: fresh Library → import `locked.pdf` and `corrupt.pdf` without opening editor | Real English text, no raw keys | Dialog shows `Password` / `Unlock`; error pill shows `corrupt.pdf` with real copy | **OK** |
| Filename sanitisation | `__probe__review.test.ts`: symbols-only, `/ \ :` + controls, emoji, RTL, 300 chars | `<sanitised> – 2026-12-08.pdf`, no forbidden chars, capped | `Untitled – 2026-12-08.pdf`, `a b c d e – ...`, `Notes 📓✨🎉 – ...`, `ملاحظات عربية – ...`, 100-char title + date | **OK** |
| 500-page tile pool peak (unit) | `__probe__review.test.ts`: `createRasterService` across 500 pages at scale 1.5 | Peak ≤ 96 MB (`RASTER_POOL_BYTES`) | `peakBytes=98,781,120` (~94.2 MiB ≤ 96 MB; separate from engine's 250 MB pool) | **DEFECT (Minor #2: separate pool)** |
| Built-chunk CSP scan (`dist/`) | `csp.test.ts` with `dist/` + `grep -l '6\.5\.438' dist/assets/*` | Scans `pdf-B6WRkujM.js`, `pdf.worker.min-D1ZGPCaH.js`, `export-CSnG605X.js`, 13 inline font chunks; 0 unguarded sites | 6/6 pass; `6.5.438` in `pdf-B6WRkujM.js` & `pdf.worker.min-D1ZGPCaH.js`; **however** `csp.test.ts:87` returns early silently when `dist/` is absent | **DEFECT (Minor #1)** |

---

## Fidelity and size tables

### Export fidelity (`pdfExport.test.ts`, `build.test.ts`, `b7-pdf.spec.ts`, and crop pixel probe)

| Property | Expected | Reopened PDF holds | Result |
|---|---|---|---|
| Page count, sizes, rotation, extended margin, CropBox | Preserved; rotated `links.pdf` p2 `[792, 612, 0]`, p3 `[842, 595, 0]`, CropBox ∩ MediaBox | Verified in `b7-pdf.spec.ts` (`[612,792,0]`, `[792,612,0]`, `[842,595,0]`), `sources.test.ts`, `build.test.ts` | **OK** |
| Vector ink | Grouped Flate path streams, nonzero fill, 0 image XObjects for ink | `images: 0`, `paths >= 6` in E2E; `build.test.ts` confirms grouped paths & shared ExtGState | **OK** |
| Highlighters | One isolated transparency group per page: `/Multiply` α 0.48 (light), `/Screen` α 0.42 (dark), `ca`/`CA` set | Verified in `b7-pdf.spec.ts` (`multiply >= 1`) and `build.test.ts` (including own mutant #21) | **OK** |
| Pencil & tape | Pencil full outline with grain holes (R9); tape stored alpha | Verified in `build.test.ts` (`pencilShadingFixture` holes, tape alpha) | **OK** |
| Images & crop | Stored bytes, crop as `re W n` clip + scaled `cm` | Verified by E2E crop row (both mutants killed) + crop pixel probe (`red:0, green:179743, blue:0`) | **OK** |
| Procedural & custom templates | Vector path ops / stored image; `includeLines: false` omits lines | Verified in `template.test.ts`, `recordTemplate.test.ts`, `pdfExport.test.ts` | **OK** |
| Embedded PDF backgrounds | Vector form XObjects with selectable text, `/Annots` flattened & dropped, never `/Encrypt` | Verified in `b7-pdf.spec.ts` (`Chapter one`, `Page two is rotated`, `Chapter three`) & `sources.test.ts` | **OK** |
| Typed text & non-Latin fallback | 4 embedded WOFF 1.0 faces selectable; uncovered glyphs (e.g. Polish/Greek/Cyrillic/CJK/emoji) rasterised at 300 dpi via `needs` | Verified in `pdfExport.test.ts`, `fontFiles.test.ts`, `client.test.ts` | **OK** |
| Print-friendly | White paper (`1 1 1`), light-paper ink, subtle lines; PDF pages uninverted | Verified in `b7-pdf.spec.ts` (`firstFill` `0.133 0.129 0.161` → `1 1 1`) & `build.test.ts` | **OK** |
| Metadata & determinism | Title, Creator/Producer `NotEnoughNotes`, dates from `plan.meta.createdAtMs`; same bytes for same plan+clock | Verified in `build.test.ts` (mutant #16 `Date.now()` killed) & `b7-pdf.spec.ts` (`undatedPdf` equal) | **OK** |

### Size table (per 1,000 strokes, KB = 1,000 B; `pdfExport.bench.ts`)

| Pen (PRD `PDF-2` budget) | Author's note (words / letters) | Reviewer's run (words / letters) | Status |
|---|---|---|---|
| Ballpoint, variable (180 KB) | 497 KB (2.76×) / 205 KB (1.14×) | 497 KB (2.76×) / 205 KB (1.14×) | Exceeds on words (Minor #3) |
| Fountain, variable (180 KB) | 470 KB (2.61×) / 159 KB (0.88×) | 470 KB (2.61×) / 159 KB (0.88×) | Exceeds on words (Minor #3) |
| Fineliner, uniform (60 KB) | 493 KB (8.21×) / 203 KB (3.38×) | 493 KB (8.21×) / 203 KB (3.38×) | Exceeds (Minor #3) |
| Highlighter, uniform (60 KB) | 245 KB (4.08×) / 166 KB (2.76×) | 245 KB (4.08×) / 166 KB (2.76×) | Exceeds (Minor #3) |
| Pencil (outside budget, R9) | 818 KB / 324 KB | 818 KB / 324 KB | Outside budget (R9) |
| 20-page realistic notebook | 2,834.1 KiB vs 950.7 KiB (2.98×) | 2,834.1 KiB vs 950.7 KiB (2.98×) | Exceeds (Minor #3) |
| E2E `links.pdf` row (6 short strokes + 1 HL) | 4,879 B ≤ 7,954 B | 4,882 B ≤ 7,954 B | PASS |

---

## Failure-proof table

Every mutation was applied to one clean tracked file at a time, tested, and immediately restored with `git restore` (verified clean `git diff --stat` between rows).

| # | Requirement | Mutation | Test run | Result |
|---|---|---|---|---|
| 1 | 2,000-page cap | Skip `count > PDF_MAX_PAGES` in `pdf/preflight.ts:103` | `pdf/import.test.ts` | **KILLED (FAIL)** |
| 2 | `D5`: asset before pages | Move `registerAsset` after `runInBatches` in `pdf/import.ts` | `pdf/import.test.ts` | **KILLED (FAIL)** |
| 3 | Insert is one undo step | Open+end a `history.group` per batch in `pdf/insert.ts` (note: unclosed extra group survived mock — Nit #1) | `pdf/import.test.ts` | **KILLED (FAIL)** (with `end`; see Nit #1) |
| 4 | Cancelled insert leaves nothing | Skip `restoreAsset()` after `group.cancel()` in `pdf/insert.ts:185` | `pdf/import.test.ts` | **KILLED (FAIL)** |
| 5 | Import blocker released | Skip `unregister()` in `withImportBlocker` (`pdf/import.ts:202`) | `pdf/import.test.ts` | **KILLED (FAIL)** |
| 6 | Password never logged | `console.info(password)` in `pdf/passwords.ts:24` | `pdf/import.test.ts` | **KILLED (FAIL)** |
| 7 | Worker ends on cancel | Skip `worker.terminate()` in `export/client.ts:362` | `export/client.test.ts`, `pdfExport.test.ts` | **KILLED (FAIL)** |
| 8 | Export blocker released | Skip `offBlocker()` in `export/ui/ExportSheet.tsx:269` | `export/ui/ExportSheet.test.tsx` | **KILLED (FAIL)** |
| 9 | Backup blocker released | Skip `offBlocker()` in `export/backupExporter.ts:101` | `export/backupExporter.test.ts` | **KILLED (FAIL)** |
| 10 | Crop is clipped | Drop `re W n` clip in `writeImageItem` (`export/pdf/build.ts:151`) | `build.test.ts` + crop E2E row (`/tmp/nen-b7r/dist-e2e-mut`) | **KILLED (FAIL)** (both unit & E2E) |
| 11 | Crop is applied | Return `{ x: 0, y: 0, w: 1, h: 1 }` in `validCrop` (`export/pdf/build.ts:136`) | `build.test.ts` + crop E2E row (`/tmp/nen-b7r/dist-e2e-mut`) | **KILLED (FAIL)** (both unit & E2E) |
| 12 | Never inverted | Add `ctx.filter = 'invert(1)'` before `drawImage` (`pdf/raster.ts:394`) | `pdf/raster.test.ts` + dark E2E row (`/tmp/nen-b7r/dist-e2e-mut`) | **KILLED (FAIL)** (both unit & E2E: `Expected < 40, Received: 255`) |
| 13 | Pen taps never follow links | Drop `event.pointerType === 'pen'` in `pdf/extension.ts:262` | `pdf/extension.test.ts` | **KILLED (FAIL)** |
| 14 | Unsafe links never open | Skip `isSafeLinkHref` in `pdf/links.ts:139` | `pdf/links.test.ts` | **KILLED (FAIL)** |
| 15 | `E4` | Enqueue text job on `'visible'` lane in `pdf/text.ts:194` | `pdf/text.test.ts` | **KILLED (FAIL)** |
| 16 | Deterministic bytes | Use `new Date(Date.now())` in `export/pdf/build.ts:305` | `export/pdf/build.test.ts` | **KILLED (FAIL)** |
| 17 | Install ref count | Remove `if (current.count > 0) return;` in `src/app/editor/installs.ts:228` | `src/app/editor/installs.test.ts` | **KILLED (FAIL)** |
| 18 | `'pending'` is never cached | Ignore `renderState.sawPending` in `templates/thumbnails.ts:804` | `templates/thumbnails.installs.test.ts` | **KILLED (FAIL)** |
| 19 | Boots stay light | Add `import 'pdfjs-dist'` to `pdf/boot.ts` | `pdf/bootGraph.test.ts` | **KILLED (FAIL)** |
| 20 | **(Own mutant 1)** Lasso suppresses link taps | Remove `ctx.tools.activeId() === 'lasso'` check in `pdf/extension.ts:263` | `pdf/extension.test.ts` | **KILLED (FAIL)** |
| 21 | **(Own mutant 2)** Dark highlighter `/Screen` blend | Force `'Multiply'` in `highlighterBlend` (`export/pdf/strokes.ts:129`) | `export/pdf/build.test.ts` | **KILLED (FAIL)** |

---

## Bundle table (`bundle-report` & `check:bundle`, base `0eabeb1` → head `80c807e`)

| Scope | Base (gz) | Head (gz) | Delta (gz) | Cap | Status |
|---|---|---|---|---|---|
| Initial JS (library entry) | 184.6 KB | 185.4 KB | **+0.79 KB** (+817 B) | +1,024 B delta; ≤ 200 KB total | **PASS** (on train 9: ~190.5 + 0.79 ≈ 191.3 KB ≤ 200 KB) |
| Editor route JS | 163.1 KB | 182.4 KB | **+19.3 KB** (+19,796 B) | ≤ 250 KB total | **PASS** |
| Precache raw total (287 files) | — | 9.02 MB | — | ≤ 12.00 MB | **PASS** |
| 13 inline WOFF font chunks (in precache, lazy on export) | 0 B | 382,048 B gz (508,976 B raw) | +382.0 KB gz | — | Lazy only |
| Lucide icons in initial set | 61 | 61 | 0 | — | **PASS** |

- **Could load later:** The editor route adds ~19.3 KB gz (`pdf-*.js` 22.4 KB gz + `import` 2.2 KB + `pdfjs` loader 1.3 KB + `hostStore` 1.1 KB). A lazy stub that loads the PDF install only when a notebook actually contains a PDF page would recover most of that if editor budget tightens later (not needed today at 182.4 / 250 KB).
- `pdf.js` (`pdf-B6WRkujM.js`, `pdf.worker.min-D1ZGPCaH.js`) and `export-CSnG605X.js` (`@cantoo/pdf-lib` + `@pdf-lib/fontkit`) load only on first PDF use / export.

---

## Timing table

| Metric | Author's note | Reviewer's measurement | Budget | Load (`uptime`) |
|---|---|---|---|---|
| First paint of `hundred.pdf` (3 runs, chromium-landscape) | 2,524 / **703** / 1,210 ms | 2,992 / 1,007 / **906 ms** | ≤ 2,000 ms (fastest of 3, T1) | 12.34 |
| 20-page export bench (`pdfExport.bench.ts`) | Median CPU 2,841 ms, wall 3,346 ms | Median CPU **2,663 ms** (plan 12, worker 2,652), wall **2,388 ms** | ≤ 5,000 ms | 17.85 |
| 300-page import long tasks (chromium-landscape) | 6,236 ms; max 219 ms (LoAF re-runs: 121 / 103 / 103 ms) | 2,679 ms; 9 long tasks, **max 103 ms** | No task > 200 ms (ideal < 50 ms) | 19.16 |
| 300-page scroll long tasks (chromium-landscape) | Max 167 ms | 24 long tasks, **max 130 ms** | No freeze > 200 ms | 19.16 |
| 300-page Prepare long tasks (chromium-landscape) | 2,984 ms, **0 long tasks** | 1,472 ms, **0 long tasks** (max 0 ms) | Worker off main thread | 19.16 |
| 500-page tile pool peak | Unit LRU cap 96 MB; browser unmeasured | Unit 500-page probe: **98,781,120 B** (~94.2 MiB ≤ 96 MB); browser **unverified** | ≤ 250 MB combined (engine 250 + B7 96 = 346 MB worst case) | — |

---

## Numbered issues

### 1. [MAJOR] Failed or interrupted PDF import leaves an orphan `nb:` doc that pins its blob forever and can be published as a partial notebook by B11 sync
- **File:** [import.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b7-pdf/src/features/pdf/import.ts#L104-L171)
- **What is wrong:** `writePdfNotebook` writes `blobStore.put` → `docStore.open('nb:' + id)` → `ensureMeta` + `registerAsset` → 25-page batches of `pages.create` → `flush()` → `lib.create(...)`. If storage fails after batch 1 (or the tab reloads mid-import on a large PDF), `lib.create` never runs, leaving an unlisted `nb:` doc in IndexedDB containing a partial set of pages and its PDF asset ref.
- **Evidence:** In our `__probe__orphan.test.ts` probe (failing after batch 1 of `hundred.pdf`), `nb:Ppm9EAprSU1L130U` remained in IDB with 25 pages and 0 library entries. Running `runBlobGc` +30 days in the future deleted 0 blobs (`blobsBefore: 1, blobsAfter: 1`) because `src/storage/blobGc.ts:261-290` scans every stored `nb:` doc. On train 8+ / `Kav1n/train-9-stage`, B11's `relinkOrphans` (`src/sync/engine/purge.ts:507`) re-links any stored `nb:` doc without a library entry once two reconciliations ≥24h apart find it, calling `create(existingId)` and publishing that **partial** 25-page import as "Recovered notebook" and syncing it to Drive.
- **Suggested fix:** In the fix round (or coordinated with B2/B11), either: (a) add a `docStore.discard(docId)` method for never-published local docs and call it in `writePdfNotebook`'s `catch`; or (b) mark the `nb:` doc meta with an unfinished-import flag cleared right before `lib.create`, and have `relinkOrphans` skip unfinished imports (and let GC collect them).

### 2. [MINOR] `csp.test.ts` built-chunk scan silently passes with 0 assertions when `dist/` is absent
- **File:** [csp.test.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b7-pdf/src/features/pdf/csp.test.ts#L85-L105)
- **What is wrong:** Line 87 (`if (!fs.existsSync(assets)) return;`) exits early and reports the test as **passed** whenever `dist/assets` does not exist (which is always true during CI stages 3 and 5 before `npm run build` runs in stage 6).
- **Evidence:** On a clean checkout without `dist/`, `npx vitest run src/features/pdf/csp.test.ts` reports 6/6 passed even though the built-chunk scan executed 0 assertions.
- **Suggested fix:** Use `it.skipIf(!fs.existsSync(assets))` so a skipped scan is visible, or move the built-chunk CSP scan into `scripts/check-dist.ts` so it always runs right after `npm run build` in CI.

### 3. [MINOR] Separate 96 MB PDF raster pool sits outside the engine's 250 MB tile pool (346 MB worst case)
- **File:** [constants.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b7-pdf/src/features/pdf/constants.ts#L16), [raster.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b7-pdf/src/features/pdf/raster.ts#L296)
- **What is wrong:** `RASTER_POOL_BYTES` (96 MB) is enforced independently of the engine's `POOL_CAP_BYTES` (250 MB), giving a 346 MB combined worst case against ADR-0002 §6's 250 MB budget, and the 500-page browser peak is unmeasured.
- **Evidence:** Code inspection + `docs/notes/B7.md` open issue 3 (`BackgroundEnv` only exposes `invalidate` and `paperVar`). Our 500-page unit probe peaked at 94.2 MiB within B7's own 96 MB cap.
- **Suggested fix:** Track as an engine follow-up to let `BackgroundEnv` charge rasters to the shared 250 MB pool, and measure 500-page Safari memory in Q1.

### 4. [MINOR] `PDF-2` stroke size budget exceeded on realistic handwriting (2.98× overall; fineliner up to 8.21×)
- **File:** [strokes.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b7-pdf/src/features/export/pdf/strokes.ts#L87-L95)
- **What is wrong:** Writing every stroke as a filled outline causes uniform-width pens (fineliner, highlighter) to cost as much as variable-width pens, pushing a realistic 20-page notebook to 2.98× the PRD `PDF-2` budget.
- **Evidence:** Confirmed on `pdfExport.bench.ts`: `2,834.1 KiB` counted vs `950.7 KiB` budget (2.98×); fineliner words `493 KB` vs `60 KB` budget (8.21×).
- **Suggested fix:** Emit uniform-width pens (fineliner, highlighter) as stroked centrelines with line width `w` (or get coordinator approval to amend PRD §5.8 `PDF-2` to measured per-pen budgets).

### 5. [NIT] `import.test.ts` `insertContext` mock does not count `ctx.history.group()` calls independently of `ended`
- **File:** [import.test.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b7-pdf/src/features/pdf/import.test.ts#L590-L604)
- **What is wrong:** `insertContext` returns the same shared `group` object on every `ctx.history.group()` call without incrementing a `created` counter.
- **Evidence:** When a mutant opened a new `ctx.history.group()` on batches 2–4 without calling `end()` on them, `import.test.ts` stayed green; adding `end()` per batch killed it immediately (`ended: 4 !== 1`).
- **Suggested fix:** Add a `created` counter to `group` in `insertContext` and assert `group.created === 1`.

### 6. [NIT] First header-CSP E2E row (`links.pdf`) does not assert worker routing in `routed`
- **File:** [b7-pdf.spec.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b7-pdf/e2e/b7-pdf.spec.ts#L728-L730)
- **What is wrong:** Line 729 only asserts `routed.some((entry) => entry.startsWith('document '))`, whereas the second row (`fonts.pdf`, lines 780–781) asserts both `pdf.worker` and `export-*.js`. (Non-blocking since both workers are printed in the log and asserted in row 2.)

---

## Deviations and open issues assessment

| Deviation / Open issue | Reviewer view |
|---|---|
| **D1: Library entry written last (item 2)** | Good UX intent (never show a partial notebook in Library), but creates Major #1 (orphan `nb:` doc + pinned blob + B11 `relinkOrphans` publishing partial notebook). Must pair with discard/unfinished-import guard. |
| **D2: `?inline` WOFF 1.0 chunks instead of `?url` WOFF2 (item 9)** | **Accepted.** Well-justified (fontkit 1.1.1 WOFF2 subset bug + Workbox offline precache). Precache stays 9.02 MB ≤ 12 MB, initial JS unchanged, fonts load lazily only during export (`src/features/README.md` already updated to say `?inline`). |
| **D3: 4096 / 2896 / 2048 px template ladder (item 7)** | **Accepted.** Strictly better UX than refusing dense PDF pages on first size while still respecting `MAX_CUSTOM_TEMPLATE_DIM_PX` (R5a) and `MAX_CUSTOM_TEMPLATE_BYTES`. |
| **D4: History label `t('pages.insertPdf')` instead of `'pdf.insert'` (item 3)** | **Accepted.** User-facing undo labels must be localised. |
| **D5: PasswordDialog & LinkChip folded into `PdfHostUi.tsx` & `PdfOverlay.tsx`** | **Accepted.** Cleanly avoids 2 extra lazy chunks and `modulepreload` entries in the library entry while keeping the exact U1 `Dialog` / `Popover` semantics. |
| **D6: Late host registration (`lateBoot.ts`, `host.ts`)** | **Accepted.** Keeps initial JS delta at +817 B gz (within +1,024 B cap). |
| **Open issue: R9 pencil full outline vs `bodyOnly`** | **Coordinator decision (R9).** Author's numbers (41× compressed at pressure 0.3) are clear and well-measured; not a defect. |
| **Open issue: PDF drag-and-drop import** | **Follow-up (B7/B9).** Not required by `PDF-1` acceptance; fine to defer. |
| **Open issue: Editor-route lazy stub (+19.8 KB gz)** | **Acceptable as-is.** Editor chunk is 182.4 KB / 250 KB (67.6 KB headroom); defer unless editor budget nears 250 KB. |

---

## Checked and fine

- **Deliverables 1–13 & rulings R1–R10:** All implemented cleanly within allowed paths and named exceptions (`R4`, `R5a/b/c`, `R6`, `R7`, `R8` exporter + unit tests, `R9`, `R10`).
- **R4 ref-counted `installEditor`:** `installs.test.ts` verifies overlapping holds from export host and editor mount in every order; mutant #17 killed.
- **R5b thumbnail lease:** `thumbnails.installs.test.ts` verifies 15 s lease, `invalidate` re-queue, and `'pending'` never cached; mutant #18 killed.
- **R5c page-menu Insert PDF… row:** Disabled when read-only, inserts after target page; `PagesUi.test.tsx` & `b4-pages.spec.ts` (11/11) pass.
- **PDF links & outline (`PDF-3`):** Finger/mouse taps follow links, pen taps & Lasso never do, hostile schemes dropped, internal links show Back pill, Outlines tab jumps.
- **Accessibility & layout:** Export sheet Split View `@layout` row (`webkit-split`) passed in author's note; `ExportSheet.test.tsx` covers keyboard navigation and aria roles; password field has `autoComplete="off"`.
- **Two-step Share/Save & Cancel:** Verified on `chromium-landscape` and `webkit-landscape`; worker terminates on Cancel/Close/error; choices preserved.

---

## Follow-ups for `KNOWN_ISSUES`

- **B11w / B7 fix round (R8):** Merge train 9, wire `registerPdfBackupExporter`, `createLateRequestBlob`, and `writeExport` in compose region B7, and add the `[SYNC-3]` E2E row.
- **B7 / Storage (B2) / B11:** Resolve orphan `nb:` doc + pinned blob after failed/interrupted PDF import (Major #1).
- **B7 or B3x (R1):** Whichever merges second in train 9 adds the tape-export E2E row.
- **B3s + B7 (R7):** Expose `renderSelection` on `SelectionApi` and wire `selection.shareImage`.
- **Coordinator (R9):** Decide on pencil `bodyOnly` default from R9 measurements + Q1.
- **Coordinator / B7:** Decide on `PDF-2` stroke size budget (centreline uniform pens vs PRD amendment).
- **Engine:** Charge background rasters to the shared 250 MB tile pool (Minor #2); fix faint 1024 px tile seams (Item 8 audit); resolve `darkPaperHex` on dark PDF pages (Item 8 audit).
- **Model:** Move `pageOrders(prev, next, n)` into `@/model`; drop redundant default `template` on PDF pages (Item 8 audit).
- **B7 / B9:** PDF drag-and-drop import (Item 8 audit).
- **Platform:** WebKit anchor-download Save reliability on iPad Safari (`src/platform/web.ts:396-410`).

---

## Coverage & Unverified items

- **Coverage (`ci-slot.sh` ticket 201 on `/tmp/nen-b7r/tree`, exit 0):** 39 files, 405 tests passed in 69.37s. Overall `src/features/{pdf,export}/**`: **93.93% lines / 85.06% branches**.
  - `src/features/pdf`: `pdf/` **92.5% lines / 85.13% branches**, `pdf/ui/` **57.44% lines / 42.1% branches** (`PdfHostUi.tsx` and `exportRaster.ts` are E2E-only) — combined well above 75% / 65%.
  - `src/features/export` (excluding B2w's `export/nen/`): `export/` **96.5% lines / 91.82% branches**, `export/pdf/` **95.14% lines / 78.22% branches**, `export/ui/` **100% lines / 89.23% branches** — well above 75% / 65%.
- **Unverified (no real iPad / Mac):** Real-iPad first paint and 20-page export times (Q1), real Safari memory with 500 PDF pages (Q1), iPad Share to Files / AirDrop and WebKit Save landing (H1), Apple Preview blend-mode rendering (H1), VoiceOver announcements on iPadOS.
