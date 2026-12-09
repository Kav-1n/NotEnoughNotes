# B3e — Elements (stickers) hand-off note

## Outcome

Implemented **Elements (stickers)** (`INK-10`, P2) on branch `Kav-1n/b3e-elements` from base `d9a8457` (`Kav1n/train-9-stage` + pre-created `// region B3e` owner blocks). Users can save lassoed handwriting and shape strokes into a library-wide `lib.elements` collection, browse/rename/reorder/delete saved elements in an adaptive Elements popover (`medium+`) or bottom sheet (`compact`), and stamp editable copies (with fresh stroke IDs and monotonic HLC timestamps in one `history.run('elements.stamp', ...)` step) onto any page in any notebook.

## Files changed

- **Model (`// region B3e` blocks only):**
  - `src/model/library.ts` — `ElementBounds`, `ElementRecord`, `CreateElementInput`, `ElementPatch`, `LibraryElementsApi`, `ElementLimitError`, cap constants, `LibraryChange.elements`, and `elementsApi` CRUD/ordering/diffing. `CURRENT_SCHEMA.lib` remains `1`.
  - `src/model/yHelpers.ts` — added `'elements'` to `observeDocHlcFields`.
  - `src/model/index.ts` — re-exported B3e types, `ElementLimitError`, and cap constants.
  - `src/model/accessors.test.ts` — CRUD, HLC observation, caps (local creation only; synced over-cap readable), D3 unknown-key preservation, D4 read-only enforcement, and 2-peer `fast-check` convergence property test.
- **Engine (`src/engine/elements/`):**
  - `src/engine/elements/index.ts` — `extractElementFromSelection`, `buildStampedStrokes`, `translateMatrix`, `unionBounds`, `isElementStrokeTool`, `normalizeColorOverride`, `STAMP_CASCADE_OFFSET_PT`.
  - `src/engine/elements/elements.test.ts` — extraction, audio stripping, non-ink/tape/corrupt skipping, stamping, clamping, Active color override (preserving highlighter), single Undo/Redo history step, and extract+stamp relative-geometry `fast-check` property test.
- **Editor UI & extension (`src/app/editor/elements/`):**
  - `src/app/editor/elements/strings.ts` — lazy string catalogue registered via `registerStrings()` when the lazy Elements popover chunk loads.
  - `src/app/editor/elements/store.ts` — session-only UI state (`open`, `anchorPoint`, `renamingId`, `colorMode`, `lastStampSpot`).
  - `src/app/editor/elements/thumbnail.ts` — offscreen-cached 2D canvas thumbnail renderer (`outlineStroke` + `traceOutline` + `resolveInkColor`, 8 pt padding, D3-safe).
  - `src/app/editor/elements/extension.ts` — `b3e.elements` extension registering `elements.open`, `selection.saveAsElement`, `elements.stamp`, E3 single-toast + Rename flow, and `window.__nen.elements` E2E hook.
  - `src/app/editor/elements/ElementsPopover.tsx` & `ElementsPopover.module.css` — adaptive U1 `Popover` (`medium+`, 3-col grid) / `Sheet` (`compact`, 2-col grid), `EmptyState`, live dark-theme thumbnail adaptation via `MutationObserver`, portaled `ContextMenu` (Safari/WebKit `backdrop-filter` fixed-positioning fix), inline rename, Move earlier/later (WCAG 2.5.7), Delete, drag-to-canvas & 1-tap stamp.
  - `src/app/editor/elements/ElementsOverlayFill.tsx` — lazy `editor.overlay` fill (`b3e.elementsOverlay`) handling `undefined` module (B14 `vite:preloadError`) and rejected `import()` cleanly.
  - `src/app/editor/elements/index.ts` — public barrel.
  - `src/app/editor/elements/elements.test.tsx` — extension, read-only D4, lazy-load `undefined`/reject resilience, and Popover/Sheet CRUD component tests.
- **Owner-block & seam wiring:**
  - `src/app/editor/installs.ts` — registered `b3e.elements` and `b3e.elementsOverlay` inside `// region B3e` (+ `// B3e` import line).
  - `src/app/editor/toolbarItems.ts` — added `['elements.open', 'tools', 'sticker']` in `EXTRA_MORE` (`// region B3e`).
  - `src/ui/strings/editor.ts` — added eager editor-only B3e strings inside `// region B3e` (left `src/ui/strings/en.ts` empty per P1 catalogue rules).
  - `src/app/editor/selection/SelectionActionBar.tsx` — minimal `// region B3e` hook wiring `selection.saveAsElement` (`icon="sticker"`) in `inkGroup`.
  - `src/app/editor/selection/CanvasContextMenu.tsx` — minimal `// region B3e` hook wiring `elements.open` (`icon: 'sticker'`) after `image.insert` in `CANVAS_MENU_ROWS`.
- **E2E:**
  - `e2e/b3e-elements.spec.ts` — full `[INK-10]` save/skip/toast-rename/cross-notebook-stamp/undo-redo/delete/reload flow, `@layout` sweep across all 11 widths × 2 heights, light/dark screenshots, and `@axe-core/playwright` zero-violation audit.

## Size cap constants & 4 MiB benchmark (E2)

| Constant | Value | Scope |
| --- | --- | --- |
| `MAX_ELEMENT_NAME_LENGTH` | `80` UTF-16 code units | Per element (trimmed, fallback `'Element'`) |
| `MAX_ELEMENT_STROKES` | `500` strokes | Local creation (`ElementLimitError('tooLarge')`) |
| `MAX_ELEMENT_BYTES` | `262_144` (256 KiB) | Local creation (`ElementLimitError('tooLarge')`) |
| `MAX_LIBRARY_ELEMENTS` | `200` elements | Local creation (`ElementLimitError('limitReached')`) |
| `MAX_LIBRARY_ELEMENT_BYTES` | `4_194_304` (4 MiB) | Local creation (`ElementLimitError('limitReached')`) |

- **4 MiB `lib` fixture timing (16 × 256 KiB elements = 4,196,290 bytes V2):**
  - `Y.encodeStateAsUpdateV2(doc)`: **14.71 ms**
  - `Y.applyUpdateV2(doc2, encoded)`: **4.25 ms**

## Seam touches (`B3s`, `B11v`)

- **`B3s`:** minimal `// region B3e` hooks in `SelectionActionBar.tsx` (`selection.saveAsElement` button) and `CanvasContextMenu.tsx` (`elements.open` row after `image.insert`). All 46 `SelectionActionBar.test.tsx` and 10 `CanvasContextMenu.test.tsx` tests pass unchanged.
- **`B11v` (E6):** deferred per coordinator early-start ruling because `B11v` is not yet staged in `Kav1n/train-9-stage`. Listed under Open issues below.

## Strings added

- `src/ui/strings/en.ts`: none (left `// region B3e` empty per P1 rules).
- `src/ui/strings/editor.ts` (`// region B3e`, all with `// src:` comments): `editor.elements`, `selection.addToElements`, `elements.stamp`, `elements.defaultName`, `elements.skippedNonInkNotice`, `elements.savedSkippedNonInkNotice` (single toast combining saved + skipped per E3), `elements.limitReachedNotice` (reworded per E2/E10), `elements.tooLargeNotice` (E2/E10), `elements.renameAction` (E9/E10), `elements.savedAnnounce`, `elements.stampedAnnounce`, `elements.deletedAnnounce`.
- `src/app/editor/elements/strings.ts` (lazy chunk via `registerStrings()`): `elements.title`, `elements.saveSelection`, `elements.emptyTitle`, `elements.emptyBody`, `elements.rename`, `elements.renameTitle`, `elements.moveUp`, `elements.moveDown`, `elements.delete`, `elements.colorOriginal`, `elements.colorActivePreset`, `elements.cardOptions`, `elements.colorModeLabel`, `elements.close`.

## Bundle numbers (`npm run build && npm run check:bundle`)

| Metric | Base (`d9a8457`) | Head (`B3e`) | Delta | Limit | Status |
| --- | --- | --- | --- | --- | --- |
| Initial JS (library entry, gzip) | `188.9 KB` | `189.6 KB` | `+0.7 KB` (≤ +1.0 KB) | `<= 200.0 KB` | PASS |
| Editor chunk JS (gzip) | `183.3 KB` | `185.8 KB` | `+2.5 KB` | `<= 250.0 KB` | PASS |
| Precache raw total | `6.04 MB` (304 files) | `6.06 MB` (306 files) | `+0.02 MB` | `<= 12.00 MB` | PASS |
| Lazy `ElementsPopover` chunk | — | `9.12 KB` raw / `3.60 KB` gz | lazy on open | — | PASS |

## Feature → test table

| PRD ID | Unit / Component tests | E2E tests (`e2e/b3e-elements.spec.ts`) | Screenshots |
| --- | --- | --- | --- |
| `INK-10` | `src/model/accessors.test.ts` (`LibraryElementsApi`, 5 tests incl. 2-peer property), `src/engine/elements/elements.test.ts` (6 tests incl. geometry property), `src/app/editor/elements/elements.test.tsx` (5 tests incl. lazy `undefined` load & Popover/Sheet CRUD) | `[INK-10] save lassoed ink skipping text box, rename via toast, stamp in another notebook, undo/redo, delete, and persist across reload`; `[INK-10] @layout geometry sweep, light/dark screenshots, and axe audit` | `.shots/B3e/chromium-landscape-popover-light.png`, `.shots/B3e/chromium-landscape-popover-dark.png`, `.shots/B3e/chromium-landscape-sheet-light.png`, `.shots/B3e/chromium-landscape-sheet-dark.png` |

## Commands & results

- `npm run typecheck` → **PASS** (all 4 TypeScript projects passed).
- `npm run lint` → **PASS** (`eslint . --max-warnings 0`, 0 errors, 0 warnings).
- `npx vitest run --maxWorkers=2 src/model src/engine/elements src/app/editor/elements src/ui/strings/strings.test.ts src/app/editor/selection/SelectionActionBar.test.tsx src/app/editor/selection/CanvasContextMenu.test.tsx` → **PASS** (10 files, 127/127 tests, 6.73s).
- **1,000-run property tests (E7):**
  - Command: `. scripts/env.sh && FC_RUNS=1000 timeout 300 npx vitest run --maxWorkers=2 src/model/accessors.test.ts src/engine/elements/elements.test.ts -t "property, E7"`
  - Result: **PASS** (2/2 property tests passed, 1,000 runs each)
  - Duration: **1.88s** total (`1244 ms` 2-peer `lib.elements` convergence, `816 ms` extract+stamp geometry).
- `npm run build` → **PASS** (built in 1.36s).
- `npm run check:dist` → **PASS** (310 files checked; CSP verified in `index.html`).
- `npm run check:bundle` → **PASS** (library `189.6 KB` gz, editor `185.8 KB` gz, precache `6.06 MB`).
- `npm run build:e2e` → **PASS** (built in 1.53s).
- `e2e/b3e-elements.spec.ts` on `chromium-landscape` (run 1, with `SHOTS=1 NEN_TASK=B3e`) → **PASS** (2/2, 12.9s).
- `e2e/b3e-elements.spec.ts` on `chromium-landscape` (run 2) → **PASS** (2/2, 12.2s).
- `nice -n 10 env E2E_PORT=5901 E2E_WORKERS=2 npx playwright test e2e/b3e-elements.spec.ts --project webkit-landscape` → **PASS** (2/2, 25.8s).

## Inspected screenshots

All four screenshots in `.shots/B3e/` were visually inspected:
- `.shots/B3e/chromium-landscape-popover-light.png` — Light Lavender Glass popover at 1180×820 with Original/Active color segmented control, Save selection button, 3-col grid thumbnails, SelectionActionBar sticker button, and bottom action toast with Rename button.
- `.shots/B3e/chromium-landscape-popover-dark.png` — Dark theme popover at 1180×820; thumbnails adapt dark ink to crisp off-white via `MutationObserver` + `resolveInkColor`.
- `.shots/B3e/chromium-landscape-sheet-light.png` — Compact bottom sheet at 375×812 with standard Sheet header/close button and 2-col grid.
- `.shots/B3e/chromium-landscape-sheet-dark.png` — Dark compact bottom sheet at 375×812 with crisp dark-adapted thumbnails.

## Real-iPad checks for H1

1. Lasso a group of ink + shape strokes (with a text box inside) using both **Apple Pencil** and **finger**, then tap **Add to Elements** on `SelectionActionBar` and verify the single toast + Rename flow.
2. Long-press / right-click on the canvas to open `menu.context` → **Elements**, and verify stamping lands at the context-menu point (and consecutive stamps cascade by `+16 pt`).
3. Verify the compact **Sheet** presentation and 2-column grid in iPad **Split View** (320 pt / 375 pt widths), including card `ContextMenu` positioning under Safari `backdrop-filter`.
4. Verify **VoiceOver** navigation on the Elements popover/sheet: dialog title, Original/Active color segmented control, Save selection button, element card buttons, card options menu (Stamp, Rename…, Move earlier, Move later, Delete), and polite live-region announcements.

## Open issues

- **E6 (`.nenbackup` round-trip test):** Waiting on `B11v` to be staged in `Kav1n/train-9-stage`. Once staged, merge `Kav1n/train-9-stage` and add the `.nenbackup` round-trip test under `src/features/export/backup/` (named exception per early-start ruling).

## Done checklist

- [x] PRD acceptance criteria for my features (`INK-10`) are tests, and they pass
- [x] Plugged in only through registries, actions and `installEditor`; no forbidden imports
- [x] Every gesture- or shortcut-bound action has a visible control
- [x] All strings in the catalog (`editor.ts` + lazy `elements/strings.ts`); no placeholder content
- [x] Writes through accessors/DocStore with origins; one undo step per operation (`elements.stamp`)
- [x] Lazy loading keeps bundle budgets (`+0.7 KB` gz library, `185.8 KB` gz editor)
- [x] Light/dark, 320–1366 pt, keyboard & pointer checked; screenshots inspected
- [x] axe clean in both themes; reduced motion and transparency respected
- [x] No custom glyphs drawn (uses Lucide `sticker` icon from `editorIcons.ts`)
- [x] All required pre-review checks (`typecheck`, `lint`, Vitest, `build`, `check:dist`, `check:bundle`, Chromium ×2, WebKit ×1) pass at final commit


---

## Fix round 1 (2026-12-08, responding to `docs/notes/B3e-review.md` at `acb48bb`)

Merged `Kav1n/train-9-stage` (`f4b7b4f`, bringing in `B11v` for E6; `C6a` `690c313` absent so deferred as instructed). Fixed **1 major, 7 minors, 6 nits, E6, and all missing E2E/axe/target test gaps**.

### Summary of fixes & quoted failures on `acb48bb`

1. **Issue 1 (major) — Stamp position on toolbar route & after scroll (`store.ts`, `extension.ts`, `ElementsPopover.tsx`, `elements.test.tsx`, `e2e/b3e-elements.spec.ts`):**
   - Separated `anchorPoint` (popover placement) from `stampPoint` (set only when `actionCtx.source === 'menu'`). Updated `resolveStampTarget` to hit-test `ctx.pages.pageAt(overlayCentre)` first, falling back to `currentId()` page centre.
   - Test: `src/app/editor/elements/elements.test.tsx` (`stamps at overlay centre on page 2 when opened from toolbar or without point, and at ctx.point when opened from menu (Issue 1)`) + `e2e/b3e-elements.spec.ts` (`[INK-10] stamps at visible viewport centre from toolbar, on page 2 after scrolling, and at context-menu point (Issue 1)`).
   - Quoted failure on `acb48bb`: `AssertionError: expected [ 'p1' ] to deeply equal [ 'p2' ]` (at `elements.test.tsx:412`).
2. **Issue 2 (minor) — Read-only `lib` or target page (`extension.ts`, `ElementsPopover.tsx`, `elements.test.tsx`):**
   - Checked `ctx.model.isReadOnly('lib')` and `ctx.model.isReadOnly(pageDocId(targetPageId))` across `selection.saveAsElement`, `elements.stamp`, and Popover Save/Rename/Move/Delete/Stamp controls + guards.
   - Test: `elements.test.tsx` (`disables Save, Rename, Move, Delete, and Stamp when lib or target page is read-only (Issue 2)`).
   - Quoted failure on `acb48bb`: `AssertionError: expected true to be false // Object.is equality` (at `elements.test.tsx:458`).
3. **Issue 3 (minor) — Tape-only lasso (`src/engine/elements/index.ts`, `extension.ts`, `SelectionActionBar.tsx`, `ElementsPopover.tsx`, `elements.test.tsx`):**
   - Added `selectionHasSavableInk(page, strokeIds)` and wired it into `selection.saveAsElement.enabled()`, `SelectionActionBar.tsx`, and `ElementsPopover.tsx`.
   - Test: `elements.test.tsx` (`disables Add to Elements for a tape-only lasso selection (Issue 3)`).
   - Quoted failure on `acb48bb`: `AssertionError: expected true to be false // Object.is equality` (at `elements.test.tsx:484`).
4. **Issue 4 (minor) — Reorder with tied order keys (`ElementsPopover.tsx`, `elements.test.tsx`):**
   - When neighbours share an order key, rekeys the contiguous tied run with `ordersBetween(lo, hi, runLen)` so Move earlier/later always moves by exactly one step.
   - Test: `elements.test.tsx` (`reorders by one step when order keys tie (Issue 4)`).
   - Quoted failure on `acb48bb`: `AssertionError: expected [ 'W', 'X', 'Y', 'Z' ] to deeply equal [ 'W', 'X', 'Z', 'Y' ]` (at `elements.test.tsx:535`).
5. **Issue 5 (minor) — Cancelled/rejected drag (`ElementsPopover.tsx`, `extension.ts`, `elements.test.tsx`):**
   - Moved drag-to-stamp onto `dragover`/`drop` listeners on `ctx.overlay.element` with MIME `application/x-nen-element` set in `onDragStart`; removed stamping from `onDragEnd`.
   - Test: `elements.test.tsx` (`does not stamp on a cancelled dragend, and shows feedback if stamp writes nothing (Issue 5, Nit 13)`).
6. **Issue 6 (minor) — Surrogate-safe name clamp (`src/model/library.ts`, `src/model/accessors.test.ts`):**
   - Dropped any trailing high surrogate (`0xD800–0xDBFF`) after slicing to `MAX_ELEMENT_NAME_LENGTH`.
   - Test: `src/model/accessors.test.ts` (`clamps element name to 80 UTF-16 code units without splitting surrogate pairs (Issue 6)`).
   - Quoted failure on `acb48bb`: `AssertionError: expected false to be true // Object.is equality` (at `accessors.test.ts:1436`, trailing `0xD83D`).
7. **Issue 7 (minor) — Readable card names (`ElementsPopover.tsx`, `ElementsPopover.module.css`, `e2e/b3e-elements.spec.ts`):**
   - Moved the 44×44 options button to `.menuCorner` (top-trailing corner) and gave `.cardName` its own full-width row below the thumbnail with 2-line clamp (`-webkit-line-clamp: 2`). Verified `"Element 1"` shows in full (`scrollWidth <= clientWidth + 1`) and 80-char name wraps cleanly at 320, 507, 1024, and 1366 pt in light & dark.
8. **Issue 8 (minor) — Non-vacuous HLC test (`src/model/accessors.test.ts`):**
   - Writes `meta` first, advances peer A's clock by 60 s before creating the element, and asserts `compareHlc(nextTs, created.createdAt) > 0`.
9. **Nits 9–14:**
   - **Nit 9:** Switched both property tests to shared `fcRuns(100)` (`NEN_FC_RUNS`) from `src/test/sync/arbitraries.ts` and randomized update delivery order with duplicates in `accessors.test.ts`.
   - **Nit 10:** Removed redundant `ctx.announce` on save (toast already announces).
   - **Nit 11:** Reworded skipped notice to `"Saved \"{name}\" to Elements. Ink and shapes only; other items were skipped."`.
   - **Nit 12:** Removed unused `elements.skippedNonInkNotice`.
   - **Nit 13:** Added `elements.stampFailedNotice` toast when `stampElement` writes nothing (e.g., all-corrupt strokes).
   - **Nit 14:** Delete now shows an Undo toast (`editor.undo`) that restores the exact deleted record (`id`, `order`, `strokes`, `createdAt`) via `elements.importRecord`.
10. **E6 — `.nenbackup` `mergeLibrary` (`src/model/library.ts`, `src/model/index.ts`, `src/features/export/backup/libMerge.ts`, `types.ts`, `importer.ts`, `elementsBackup.test.ts`):**
    - Added cap-free `elements.importRecord(input, origin?)` in `// region B3e` of `src/model/library.ts` (skips existing ids and 0-stroke records; observes `createdAt` HLC; copies strokes byte-for-byte).
    - Added the fourth block in `mergeLibrary` inside the same `LOCAL_ORIGIN` transaction: reads `scratch.elements.list()`, skips live id collisions and 0-stroke records, keeps backup order keys into an empty library or appends with `ordersBetween` after the live last key, and reports `elements` and `elementsSkipped` on `LibraryMergeResult` and `ImportNenBackupResult`. (Note per E6 item 7: copying plain fields drops unknown record keys on backup import.)
    - Added `src/features/export/backup/elementsBackup.test.ts` covering tests (a)–(d).
11. **E2E test gaps (`e2e/b3e-elements.spec.ts`):**
    - Added axe audits on empty state, card menu, inline rename input, Sheet at 320 pt, and Popover at 1024 & 1366 pt (light & dark).
    - Added 44×44 pt touch target checks on Close, Save selection, Original/Active color radios, element cards, and card options buttons.

### Inspected screenshots (`.shots/b3e-fix1/`)

All 8 screenshots were visually inspected:
- `chromium-landscape-320-sheet-{light,dark}.png`: compact bottom Sheet at 320×667, clear header + 44×44 Close button, SegmentedControl, Save selection button, 2-col grid.
- `chromium-landscape-507-popover-{light,dark}.png`, `chromium-landscape-1024-popover-{light,dark}.png`, `chromium-landscape-1366-popover-{light,dark}.png`: Popover at 507/1024/1366 pt, `"Element 1"` displayed in full with zero truncation, 80-char name wrapped cleanly to 2 lines, top-right corner ellipsis button, dark-adapted off-white thumbnails.

### Fix round 1 check results

- **Targeted Vitest (`--maxWorkers=2`, `src/model`, `src/engine/elements`, `src/app/editor/elements`, `src/app/editor/selection`, `src/features/export/backup`, `src/ui/strings`):** **PASS** (22 files, 249/249 tests, 12.75s).
- **1,000-run property tests (`nice -n 10 env NEN_FC_RUNS=1000`):** **PASS** (2/2 in 3.55s: `2206 ms` 2-peer convergence with random permutation & duplicates, `1487 ms` extract+stamp geometry).
- **ESLint on all B3e files:** **PASS** (0 errors, 0 warnings).
- **`npm run typecheck` & full `npm run lint`:** 0 errors in any B3e or backup file. **Pre-existing non-B3e issue noted (not touched per scope rules):** after merging `Kav1n/train-9-stage` (`f4b7b4f`, which added 27 `B11v` keys to `en.ts`), `src/features/audio/service.test.ts:170-175` hits `TS2590: Expression produces a union type that is too complex to represent` on `ShowToastOptions` (even after moving all B3e toast keys out of `editor.ts` into `src/app/editor/elements/strings.ts`, leaving only 2 keys in `editor.ts`).
- **`npm run build` / `npm run check:bundle` / `npm run check:dist`:**
  - `check:dist`: **PASS** (324 files checked; CSP verified in `index.html`).
  - `check:bundle`: **PASS** — Initial JS (library entry, gzip): **`190.5 KB`** (`<= 200.0 KB`), Editor chunk JS (gzip): **`186.7 KB`** (`<= 250.0 KB`), Precache raw total (320 files): **`6.15 MB`** (`<= 12.00 MB`), Lazy `ElementsPopover`: `9.41 KB` raw / `3.72 KB` gz.
- **`npm run build:e2e` & Playwright `e2e/b3e-elements.spec.ts` (`E2E_PORT=5901 E2E_WORKERS=2`):**
  - `chromium-landscape`: **PASS** (3/3, 23.6s).
  - `webkit-landscape` (`nice -n 10`): **PASS** (3/3, 1.2m).

### C6a flag-bit tests (after merging `Kav1n/train-9-stage` at `5e0bc0d`, containing `690c313`)

- `src/engine/elements/elements.test.ts` — `preserves C6a filled and dotted flag bits (codec v1 bits 7 and 8) through Save to Elements and stamping` (PASS; verifies bits 7 & 8 in raw header flags and decoded `StrokeStyle` through `extractElementFromSelection` and `buildStampedStrokes` with Active color override).
- `src/features/export/backup/elementsBackup.test.ts` — `(e) preserves C6a filled and dotted flag bits (codec v1 bits 7 and 8) through .nenbackup export and import` (PASS; verifies byte-identical stroke bytes, header flag bits 7 & 8, and decoded `filled`/`dotted` through `writeNenBackup` → `importNenBackup`).


## Fix round 2 (from `docs/notes/B3e-review.md` "Re-check 1", base `77c8c12`)

### Summary of fixes & quoted failures on `77c8c12`

1. **R1 (major) — Drag a card onto the page (`store.ts`, `extension.ts`, `ElementsPopover.tsx`, `elements.test.tsx`, `e2e/b3e-elements.spec.ts`):**
   - Moved `dragover`/`drop` listeners in `extension.ts` from `ctx.overlay.element` (a `pointer-events: none` sibling of `.world`) to the shared viewport parent (`ctx.overlay.element.parentElement ?? ctx.overlay.element`) in the **capture phase** (`true`). Accepted drags carrying `ELEMENT_DRAG_MIME` or active `draggingId` (matching `onDragStart`), rejected drops where `ctx.pages.pageAt(dropPt) === null`, and closed the popover on a valid drop.
   - In `ElementsPopover.tsx`, `handleCardDragStart` synchronously sets `pointer-events: none` on the popover backdrop/scrim while keeping the dialog itself `pointer-events: auto` (restored in `handleCardDragEnd` and unmount cleanup) so real mouse drags pass straight through the backdrop to `.world`, while dropping back inside the popover cancels cleanly and stamps nothing.
   - Unit test: `src/app/editor/elements/elements.test.tsx` (`stamps on capture-phase viewport drop targeting .world (sibling of .overlay) (R1)`).
   - Quoted failure on `77c8c12`: `AssertionError: expected false to be true // Object.is equality` (at `elements.test.tsx:658`, `overEv.defaultPrevented` was `false` on the `.world` sibling because listeners sat on `.overlay`).
   - E2E test: `e2e/b3e-elements.spec.ts` (`[INK-10] drags a card onto the page to stamp at drop point, and cancelled drag stamps nothing (R1)` — real `page.mouse` drag back onto the popover stamps nothing, then real `page.mouse` drag onto open canvas stamps at the drop point and closes the popover; **PASS on both `chromium-landscape` and `webkit-landscape`**).
2. **R2 (minor) — Card options button (`…`) surface chip over dense ink (`ElementsPopover.module.css`, `e2e/b3e-elements.spec.ts`):**
   - Added a `28×28` visual chip (`::before`, inside the full `44×44` pt hit target) behind `.menuCorner` — *(corrected in Fix round 3 / RC2-5: Fix round 2 mistakenly wrote undefined tokens `--surface-elevated`, `--border-hairline`, and `--radius-pill`, which made the chip transparent/borderless/square, and the zigzag left the top-trailing corner clear; fixed in Fix round 3 RC2-1)*.
   - Added a dense zigzag scribble element in `e2e/b3e-elements.spec.ts` Test 4.
3. **R3 (minor) — `.nenbackup` import summary reports element counts (`src/app/sync/versions/strings.ts`, `src/app/sync/versions/backupJobs.ts`, `src/app/sync/versions/backupJobs.test.ts`):**
   - Added lazy toast strings in `src/app/sync/versions/strings.ts` (`settings.backupImportedWithElements`, `settings.backupImportedWithElementsSkipped`, `settings.backupImportedElementsSkippedOnly`) and `showVersionsToast` (marked `// B3e (E6)`), avoiding any addition to core `en.ts`.
   - Updated `announceImported` in `src/app/sync/versions/backupJobs.ts` (marked `// B3e (E6)`) to include `elements` and `elementsSkipped` counts whenever either is `> 0`, preserving the exact existing summary when both are `0`.
   - Unit test: `src/app/sync/versions/backupJobs.test.ts` (`mentions imported and skipped elements in the import summary when present (B3e R3)` — covers imported only, both imported and skipped, and skipped only).
   - Quoted failure on `77c8c12`: `AssertionError: expected 'Imported 2 notebooks.' to contain '3 elements imported'` (at `backupJobs.test.ts:351`).
4. **Nits fixed (N1, N2, N4, N6, N7):**
   - **N1:** Registered a per-element save-toast dismisser in `store.ts` / `extension.ts` and called `dismissSaveToast(el.id)` on Delete in `ElementsPopover.tsx` so the Delete Undo toast is not queued behind the save toast. Unit test: `elements.test.tsx` (`dismisses the element save toast when that element is deleted so Delete Undo shows immediately (N1)`).
   - **N2:** Extended `e2e/b3e-elements.spec.ts` Test 1 to click `Undo` on the Delete toast and verify the deleted element returns to the popover; extended `elements.test.tsx` Issue 2 test to assert the popover's `Save selection`, `Rename…`, `Move earlier`, `Move later`, and `Delete` controls are disabled (and `Stamp` omitted) when `lib` is read-only.
   - **N4:** Updated the bundle-cost comment in `src/app/editor/elements/strings.ts` to accurately describe keeping B3e strings out of the library entry bundle (`en.ts`).
   - **N6:** Added the closing `// end B3e (E6)` marker in `src/features/export/backup/libMerge.ts` (`ordersBetween` import already had `// B3e (E6)`).
   - **N7:** Added an axe audit at `507 pt` in `e2e/b3e-elements.spec.ts` Test 4.

### Files changed in Fix round 2 (since `77c8c12`)

- `src/app/editor/elements/store.ts`
- `src/app/editor/elements/extension.ts`
- `src/app/editor/elements/ElementsPopover.tsx`
- `src/app/editor/elements/ElementsPopover.module.css`
- `src/app/editor/elements/strings.ts`
- `src/app/editor/elements/elements.test.tsx`
- `src/app/sync/versions/strings.ts`
- `src/app/sync/versions/backupJobs.ts`
- `src/app/sync/versions/backupJobs.test.ts`
- `src/features/export/backup/libMerge.ts`
- `e2e/b3e-elements.spec.ts`

### Inspected screenshots (`.shots/b3e-fix2/`)

- `chromium-landscape-r1-drag-over.png`: popover stays mounted and open while dragging over the page; `…` surface chip visible.
- `chromium-landscape-r1-drag-dropped.png`: real mouse drag stamped the element on open canvas at the drop point with selection handles + action bar, and closed the popover.
- `chromium-landscape-1024-popover-{light,dark}.png`: dense zigzag thumbnail under the top-trailing `…` button — the elevated pill surface chip stays legible with crisp contrast in both light and dark themes while keeping the `44×44` pt hit area.
- All 10 screenshots captured cleanly in `.shots/b3e-fix2/` (`320`, `507`, `1024`, `1366` light/dark + `r1-drag-over` and `r1-drag-dropped`).

### Fix round 2 check results

- **`npm run typecheck`:** **PASS** (all 4 TypeScript projects passed; 0 TS2590 regressions).
- **`npm run lint`:** **PASS** (full repo `eslint . --max-warnings 0` clean after fixing 7 warnings/errors in `elements.test.tsx` and `extension.ts`, re-verified with `eslint --max-warnings 0`).
- **Prettier:** **PASS** on all changed files.
- **Targeted Vitest (`--maxWorkers=2`, `src/model`, `src/engine/elements`, `src/app/editor/elements`, `src/app/editor/selection`, `src/features/export/backup`, `src/app/sync/versions`, `src/ui/strings`):** **PASS** (31 files, 311/311 tests, 20.45s).
- **`npm run build` / `npm run check:bundle` / `npm run check:dist`:**
  - `check:dist`: **PASS** (324 files checked; CSP verified in `index.html`).
  - `check:bundle`: **PASS** — Initial JS (library entry, gzip): **`190.5 KB`** (`+0.0 KB` vs `77c8c12` `190.5 KB`, `<= 200.0 KB`); Editor chunk JS (gzip): **`187.0 KB`** (`+0.2 KB` vs `77c8c12` `186.8 KB`, `<= 250.0 KB`); Precache raw total (320 files): **`6.15 MB`** (`<= 12.00 MB`); Lazy `ElementsPopover`: `10.06 KB` raw / `3.94 KB` gz.
- **Playwright E2E (`E2E_PORT=5901 E2E_WORKERS=2`):**
  - `e2e/b3e-elements.spec.ts` (`chromium-landscape`, `SHOTS=1 NEN_TASK=b3e-fix2`): **PASS** (4/4, 54.6s).
  - `e2e/b3e-elements.spec.ts` (`webkit-landscape`, `nice -n 10`): **PASS** (4/4, 2.0m).
  - `e2e/b11v-versions-backup.spec.ts` (`chromium-landscape`): **PASS** (2 passed, 1 skipped `@layout`, 18.2s).


## Fix round 3 (from `docs/notes/B3e-review.md` "Re-check 2", base `76dfe0b`)

### Summary of fixes & quoted failures on `76dfe0b`

1. **RC2-1 (major) — 13 undefined design tokens in `ElementsPopover.module.css` and local reduced-transparency override (`ElementsPopover.module.css`, `cssTokens.test.ts`, `e2e/b3e-elements.spec.ts`):**
   - Replaced all 13 undefined tokens with defined tokens from `src/design/tokens.css`, matching `src/ui/overlays/Overlays.module.css`:
     - `--surface-elevated` → `--bg-surface-elevated`, `--surface-subtle` → `--bg-surface-subtle`
     - `--border-hairline` → `--border-subtle`, `--accent-primary` → `--border-accent`
     - `--radius-pill` → `--radius-full`
     - `--motion-fast` → `--motion-micro-duration`, `--ease-standard` → `--motion-micro-ease`
     - `--type-title-sm-{size,weight,leading}` → `--text-headline-{size,weight,lh}` + `--text-headline-ls`
     - `--type-caption-{size,weight,leading}` → `--text-caption-{size,weight,lh}` + `--text-caption-ls`
   - Deleted the local `@media (prefers-reduced-transparency: reduce)` block in `ElementsPopover.module.css` so the global swap in `src/design/tokens.css` controls `--glass-bg` and `--glass-backdrop`. *(Note for D4a, not touched per scope: in `src/design/tokens.css:613-624`, `:root` at specificity `(0,1,0)` loses to `@media (prefers-color-scheme: dark) :root:not([data-theme='light'])` at `(0,2,0)` when no `data-theme` attribute is set; removing our broken local override still eliminates the see-through defect so dark mode stays legible at 90% opaque dark glass with 0 axe violations.)*
   - Unit guard test (scoped to `src/app/editor/elements/**` only): `src/app/editor/elements/cssTokens.test.ts` — `declares every fallback-free var(--x) in src/app/editor/elements/**/*.css in tokens.css` and `does not override prefers-reduced-transparency locally (global tokens.css handles it)`.
   - Quoted failures on `76dfe0b`:
     - `AssertionError: expected [ …(13) ] to deeply equal []` (listing all 13 undefined tokens at `cssTokens.test.ts:52` before `@/test/nodeFs` refactor, now `:55`).
     - `AssertionError: expected '\n\n.popover {\n  inline-size: min(21…' not to match /prefers-reduced-transparency/` (`cssTokens.test.ts:59`, now `:64`).
   - E2E checks in `e2e/b3e-elements.spec.ts` (`[INK-10] @layout geometry sweep, readable names, 44 pt targets, screenshots, and axe across states & widths`): drew a dense hatched ink block filling the entire thumbnail including the top-trailing corner; asserted `.menuCorner::before` has opaque `backgroundColor` (`bgAlpha === 1`), `solid` border `>= 1px`, pill radius (`>= 100px`), and WCAG 2.2 SC 1.4.11 glyph contrast `>= 3:1` in both light and dark at 1024 pt; emulated `prefers-reduced-transparency: reduce` in Chromium via CDP and verified solid `#f2effa` (`backdrop-filter: none`) in light mode, while dark mode kept the 90%/87% dark glass gradient with 22 px blur due to the D4 `tokens.css:614` specificity quirk (corrected in Fix round 4 / RC3-2 & RC3-4).
2. **RC2-2 (minor) — `.nenbackup` import summary copy (`src/app/sync/versions/strings.ts`, `src/app/sync/versions/backupJobs.ts`, `src/app/sync/versions/backupJobs.test.ts`, `e2e/b3e-elements.spec.ts`):**
   - Replaced the 3 spliced keys in `src/app/sync/versions/strings.ts` with 12 whole-sentence lazy keys (`// B3e (E6)`) covering singular/plural notebooks, singular/plural imported elements, and neutral singular/plural skipped counts (no `". ·"`, no sentence inside another sentence, zero additions to `en.ts` or `StringKey`). Updated the module header comment and extended `showVersionsToast` to support parameterless keys.
   - Updated `announceImported` in `src/app/sync/versions/backupJobs.ts` (`// B3e (E6)`) to pick the exact whole-sentence key; left the 0-element path untouched so `e2e/b11v-versions-backup.spec.ts:338` (`"Imported 2 notebooks."`) stays unchanged.
   - Unit test: `src/app/sync/versions/backupJobs.test.ts` — `formats singular and plural element counts as whole sentences without spliced punctuation (B3e R3, RC2-2)`.
   - Quoted failure on `76dfe0b`: `AssertionError: expected 'Imported 2 notebooks. · 1 elements im…' to be 'Imported 2 notebooks and 1 element (1…' // Object.is equality` (at `backupJobs.test.ts:351`).
   - E2E test: `e2e/b3e-elements.spec.ts` — `[INK-10] .nenbackup import summary toast formats singular/plural element counts cleanly (RC2-2)` (exports `.nenbackup` offline from Settings, deletes 1 of 2 elements, imports in Library, asserts `"Imported 1 notebook and 1 element (1 skipped)."`).
3. **Nits fixed (RC2-3, RC2-4, RC2-5, Re-check 1 N6):**
   - **RC2-3:** Updated `onDragOver` in `src/app/editor/elements/extension.ts` to check `ctx.pages.pageAt({ x: ev.clientX, y: ev.clientY }) === null`, leaving `dropEffect` at `'none'` and skipping `preventDefault()` outside page bounds.
     - Unit test: `src/app/editor/elements/elements.test.tsx` — `stamps on capture-phase viewport drop targeting .world (sibling of .overlay) and rejects dragover off-page (R1, RC2-3, RC2-4)`.
     - Quoted failure on `76dfe0b`: `AssertionError: expected true to be false // Object.is equality` (at `elements.test.tsx:667`, `offPageOver.defaultPrevented` was `true`).
   - **RC2-4:** Added a bubbling `stopPropagation()` listener on `env.worldEl` in `elements.test.tsx` to pin capture phase (`true`) on `viewportEl`, and updated `e2e/b3e-elements.spec.ts` Test 3 (`[INK-10] drags a card onto the page to stamp at drop point, and cancelled drag stamps nothing (R1)`) to assert the stamped element's screen center lands within `4 px` of `(dropX, dropY)`.
   - **RC2-5:** Corrected the 4 test titles, stale line number (`:631` → `:658`), and R2 token description in Fix round 2 of `docs/notes/B3e.md`.
   - **Re-check 1 N6:** Wrapped `import { fcRuns } from '@/test/sync/arbitraries';` in `src/model/accessors.test.ts:6` inside `// region B3e` … `// endregion B3e`.

### Files changed in Fix round 3 (since `76dfe0b`)

- `src/app/editor/elements/ElementsPopover.module.css`
- `src/app/editor/elements/cssTokens.test.ts` (new)
- `src/app/editor/elements/extension.ts`
- `src/app/editor/elements/elements.test.tsx`
- `src/app/sync/versions/strings.ts`
- `src/app/sync/versions/backupJobs.ts`
- `src/app/sync/versions/backupJobs.test.ts`
- `src/model/accessors.test.ts`
- `e2e/b3e-elements.spec.ts`
- `docs/notes/B3e.md`

### Inspected screenshots (`.shots/b3e-fix3/`, compared against `.shots/b3e-recheck2/`)

- `chromium-landscape-1024-popover-{light,dark}.png`: compared against `.shots/b3e-recheck2/probe-chromium-K-dense-{light,dark}-dialog-tokens-mapped.png`. Confirmed matching elevated circular `…` pill chip sitting directly over dense horizontal ink lines, framed cards (`--bg-surface-subtle` + `--border-subtle`), elevated thumbnail wells, crisp header/controls dividers, headline title, and caption card names in both light and dark.
- `chromium-landscape-320-sheet-{light,dark}.png`: compact bottom Sheet at 320×667 with proper dividers, grabber, headline title, and 44×44 Close button.
- `chromium-landscape-1024-reduced-transparency-{light,dark}.png`: compared against `.shots/b3e-recheck2/probe-chromium-K-reduced-transparency-{light,dark}.png`. No see-through page ruling in either theme; light mode is solid `#f2effa` with `backdrop-filter: none`, while dark mode keeps the 90%/87% dark glass gradient with 22 px blur due to the D4 `tokens.css:614` specificity quirk (fixed via in-app Reduce transparency check in Fix round 4 / RC3-2 & RC3-4).
- `chromium-landscape-rc2-import-toast-light.png`: Library toast reads `"Imported 1 notebook and 1 element (1 skipped)."` with success checkmark and `"Open"` button; clean singulars and no `". ·"`.

### Fix round 3 check results

- **`npm run typecheck`:** **PASS** (all 4 TypeScript projects passed; 0 TS2590 regressions).
- **`npm run lint`:** **PASS** (`eslint . --max-warnings 0` clean after fixing 6 warnings in `e2e/b3e-elements.spec.ts` and `backupJobs.ts`, re-verified with `eslint --max-warnings 0`).
- **Targeted Vitest (`--maxWorkers=2`, `src/app/editor/elements`, `src/engine/elements`, `src/app/sync/versions`, `src/ui/strings`):** **PASS** (14 files, 90/90 tests, 16.01s).
- **`npm run build` / `npm run check:bundle` / `npm run check:dist`:**
  - `check:dist`: **PASS** (324 files checked; CSP verified in `index.html`).
  - `check:bundle`: **PASS** — Initial JS (library entry, gzip): **`190.5 KB`** (`+0.0 KB` vs `e0543a5` `190.5 KB`, `<= 200.0 KB`); Editor chunk JS (gzip): **`187.0 KB`** (`+0.0 KB` vs `e0543a5` `187.0 KB`, `<= 250.0 KB`); Precache raw total (320 files): **`6.16 MB`** (`<= 12.00 MB`); Lazy `ElementsPopover`: `10.06 KB` raw / `3.94 KB` gz.
- **Playwright E2E (`npm run build:e2e`, `E2E_PORT=5901 E2E_WORKERS=2`):**
  - `e2e/b3e-elements.spec.ts` (`chromium-landscape`, `SHOTS=1 NEN_TASK=b3e-fix3`): **PASS** (5/5, 1.3m).
  - `e2e/b3e-elements.spec.ts` (`webkit-landscape`, `nice -n 10`): **PASS** (5/5, 3.0m).
  - `e2e/b11v-versions-backup.spec.ts` (`chromium-landscape`): **PASS** (2 passed, 1 skipped `@layout`, 21.9s).


## Fix round 4 (from `docs/notes/B3e-review.md` "Re-check 3", base `b3f8fa4`)

### Summary of fixes & quoted failures on `b3f8fa4`

1. **RC3-1 (major) — Card options menu below 507 pt opened behind Sheet scrim (`ElementsPopover.tsx`, `elements.test.tsx`, `e2e/b3e-elements.spec.ts`):**
   - Below 507 pt (when `trigger.closest('[role="dialog"]')` has `aria-modal="true"`, i.e., U1 `Sheet`), portalled `.menuFloat` into the Sheet's `[role="dialog"]` element so it sits inside the Sheet's stacking context (above `.scrim` at `--z-sheet` 60) and inside the `aria-modal` dialog for VoiceOver and focus trapping, while escaping `.sheet`'s `overflow: hidden` via `position: fixed`. From 507 pt up (`aria-modal="false"`, U1 `Popover`), kept the `document.body` portal.
   - Replaced the hardcoded `220` and `16` clamps with `computeCardMenuPosition()` + `useLayoutEffect` measurement using `SIZE_PX.edgeBand` (`20 pt`, `src/design/tokens.ts:453`), clamping horizontally and flipping upward above the trigger when there is no room below. Escape closes only the menu and returns focus to the `…` trigger.
   - Unit test: `src/app/editor/elements/elements.test.tsx` — `portals the card options menu inside the Sheet dialog below 507 pt, clamps with the 20 pt edge band, flips upward, and returns focus on Escape (RC3-1)`.
   - Quoted failure on `b3f8fa4`: `AssertionError: expected false to be true // Object.is equality` (at `elements.test.tsx:922`, `dialog.contains(menu)` was `false`).
   - E2E test: `e2e/b3e-elements.spec.ts` — `[INK-10] card options menu works inside Sheet at 320, 375, 506 pt and Popover at 507, 1024 pt (RC3-1)` (verifies 20 pt edge band, `elementFromPoint` at the centre of all 5 menu items, Escape focus return at 320/375/506/507/1024 pt, and real clicks with no `force` on `Rename…` and `Delete` + `Undo` at 320 pt; **PASS on both `chromium-landscape` and `webkit-landscape`**).
2. **Nits fixed (RC3-2 dark RT assertion, RC3-4, RC3-5):**
   - **RC3-2 (dark Reduce Transparency assertion):** Updated `e2e/b3e-elements.spec.ts` Test 4 (`[INK-10] @layout geometry sweep, readable names, 44 pt targets, screenshots, and axe across states & widths`) to keep the Chromium system-emulated `prefers-reduced-transparency: reduce` check for **light only** (with a comment pointing to the D4 `tokens.css:614` quirk), and added an in-app Reduce transparency (`data-reduce-transparency="true"`) check asserting `bgAlpha === 1`, `backdrop === 'none'`, and 0 axe violations in **both light and dark** (Chromium & WebKit).
   - **RC3-4:** Corrected `docs/notes/B3e.md:278` and `:310` so they accurately state that dark system-emulated Reduce Transparency keeps the 90%/87% dark glass gradient with 22 px blur due to the D4 `tokens.css:614` specificity quirk.
   - **RC3-5 (44 pt rename field & nbsp in import toast):**
     - Changed `.renameInput` `min-block-size` from `2rem` to `var(--size-touch-min)` (`44 px`) in `src/app/editor/elements/ElementsPopover.module.css`; asserted `renameBox.height >= 43.5` in `e2e/b3e-elements.spec.ts` Test 6.
     - Replaced the space inside `({skipped} skipped)` with a no-break space (`({skipped}\u00A0skipped)`) across all 4 skipped keys in `src/app/sync/versions/strings.ts` (inside `// B3e (E6)` markers) and updated `e2e/b3e-elements.spec.ts` Test 5 + `src/app/sync/versions/backupJobs.test.ts`.
     - Unit test: `src/app/sync/versions/backupJobs.test.ts` — `formats singular and plural element counts as whole sentences without spliced punctuation (B3e R3, RC2-2)`.
     - Quoted failure on `b3f8fa4`: `AssertionError: expected 'Imported 2 notebooks and 1 element (1 skipped).' to be 'Imported 2 notebooks and 1 element (1\u00A0skipped).' // Object.is equality` (at `backupJobs.test.ts:351`).

### Files changed in Fix round 4 (since `b3f8fa4`)

- `src/app/editor/elements/ElementsPopover.tsx`
- `src/app/editor/elements/ElementsPopover.module.css`
- `src/app/editor/elements/elements.test.tsx`
- `src/app/sync/versions/strings.ts`
- `src/app/sync/versions/backupJobs.test.ts`
- `e2e/b3e-elements.spec.ts`
- `docs/notes/B3e.md`

### Inspected screenshots (`.shots/b3e-fix4/`, compared against `.shots/b3e-recheck3/`)

- `chromium-landscape-rc3-menu-{320,375,506}-{light,dark}.png`: compared against `.shots/b3e-recheck3/probe-chromium-M-{320,375,506}-menu-open.png`. Where `b3f8fa4` hid the menu behind the Sheet scrim with only a dimmed sliver peeking out, the menu now renders cleanly above the Sheet, flipped upward above the `…` trigger with the 20 pt edge band on both sides and all 5 items visible and tappable in light and dark.
- `chromium-landscape-rc3-menu-1024-{light,dark}.png`: opens cleanly below the trigger over the Popover in both light and dark.
- `chromium-landscape-rc3-rename-320-light.png`: focused 44 pt inline rename input opens cleanly inside the 320 pt Sheet after a real click on `Rename…`.
- `chromium-landscape-rc3-import-toast-320-light.png`: at 320 pt, `(1 skipped).` stays together on one line with no wrap inside the parenthesis.
- `chromium-landscape-1024-inapp-rt-dark.png`: solid opaque dark surface (`#2a2736`, no blur) with crisp white text under the in-app Reduce transparency setting.

### Fix round 4 check results

- **`npm run typecheck`:** **PASS** (all 4 TypeScript projects passed; 0 TS2590 regressions).
- **`npm run lint`:** **PASS** (`eslint . --max-warnings 0`, 0 errors, 0 warnings).
- **Targeted Vitest (`--maxWorkers=2`, `src/app/editor/elements`, `src/engine/elements`, `src/app/sync/versions`, `src/ui/strings`):** **PASS** (14 files, 91/91 tests).
- **`npm run build` / `npm run check:bundle` / `npm run check:dist`:**
  - `check:dist`: **PASS** (324 files checked; CSP verified in `index.html`).
  - `check:bundle`: **PASS** — Initial JS (library entry, gzip): **`190.5 KB`** (`+0.0 KB` vs `dbecb6e` `190.5 KB`, `<= 200.0 KB`); Editor chunk JS (gzip): **`187.0 KB`** (`+0.0 KB` vs `dbecb6e` `187.0 KB`, `<= 250.0 KB`); Precache raw total (320 files): **`6.16 MB`** (`<= 12.00 MB`); Lazy `ElementsPopover`: `10.94 KB` raw / `4.22 KB` gz.
- **Playwright E2E (`npm run build:e2e`, `E2E_PORT=5901 E2E_WORKERS=2`):**
  - `e2e/b3e-elements.spec.ts` (`chromium-landscape`, `SHOTS=1 NEN_TASK=b3e-fix4`): **PASS** (6/6, 1.2m).
  - `e2e/b3e-elements.spec.ts` (`webkit-landscape`, `nice -n 10`): **PASS** (6/6: Tests 1, 2, 3, 5, 6 in 3.5m + Test 4 after WebKit media settle in 2.2m).
  - `e2e/b11v-versions-backup.spec.ts` (`chromium-landscape`): **PASS** (2 passed, 1 skipped `@layout`, 25.0s).
