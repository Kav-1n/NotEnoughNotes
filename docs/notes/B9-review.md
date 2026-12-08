VERDICT: FIX NEEDED

# B9 review: Library and organization (independent reviewer)

- **Commits reviewed:** B9 branch work `7c495c1...efc291a` (43 files, +5,299/−90 lines) plus post-B1b merge commit `fcae510` on `Kav-1n/b9-library`.
- **Reviewer:** Gemini 4 Carbon (Medium) — independent model family from the builders (Codex and Claude Sonnet 5.5). Review date: 2026-12-07.
- **Scope:** `docs/task-specs/B9.md` (Deliverables 1–8, rulings R1–R8, B11w amendments 1–5), coordinator merge resolution (`src/app/services/device/device.test.ts`, `src/test/services.ts`), post-merge Library → Editor → Back and sibling-tab purge integration with B1b, and the `e2e/u1-a11y-and-shell.spec.ts` deep-link edit.
- **Method:** Read every changed source, CSS, script, and test file line by line; inspected the coordinator's post-merge CI Playwright report; ran `npm run check:bundle`, the B9/shell/services/device/strings Vitest suites, and my own temporary Vitest (`node` + `jsdom`) and single-spec Playwright (`E2E_PORT=5879`, `E2E_WORKERS=1`) probes. All temporary probe files were deleted from the worktree and archived in `/tmp/nen-b9r/`.

**Summary:** The data-model integration, crash-safe purge pipeline (`markPurged → flush → purgeLocal`), deterministic folder/notebook projection, Quick note durability/speed, device-only persistence, bundle budget (`179.6 KB` ≤ `200.0 KB` gzip), and import boundaries are well built. However, **1 CI blocker** and **4 major UI/accessibility/integration defects** require fixes before merge:
- **Issue 1 (blocker):** Removing the duplicate wordmark from `Sidebar` in `895761c` left `"Search notebooks"` (at ≥ 1024 pt) and `"Close sidebar"` (at < 1024 pt) inside the top-left `72×44 pt` iPadOS window-controls clearance zone, failing **all 7 projects** in `e2e/library-layout.spec.ts` on the rebuilt `dist-e2e`.
- **Issue 2 (major):** Every Library `ContextMenu` (`+ New`, `…`, `Sort`, card/folder `Options`) is rendered bare as a flex sibling inside `.shell` instead of inside an anchored `Popover` / compact `Sheet`, crushing `.content` (from `320 px` to `191 px` at Slide Over width) and violating 20 pt top/right edge bands.
- **Issue 3 (major):** Whenever any folder has a child folder, `Sidebar`'s `role="tree"` exposes a sibling `<IconButton>` (`role="button"`) via `role="presentation"`, causing a **critical** WCAG 1.3.1 axe violation (`aria-required-children`) and extra Tab stops.
- **Issue 4 (major):** `#/trash` fails WCAG 2.2 SC 2.5.3 (`label-content-name-mismatch`, **serious**) in both themes because `"Delete now"` buttons have `aria-label="Delete {title} now"`.
- **Issue 5 (major, B1b + B9 integration):** Clicking **Back** in the merged Editor (`src/app/editor/EditorScreen.tsx:126`) calls `router.navigate({ kind: 'library' })` instead of `router.back()`, dropping the user at `#/` instead of returning to their active folder, `#/starred`, `#/recent`, `#/tag/<id>`, or `?q=` search view.

---

## CI & targeted test status

Per coordinator rules, I did not run a second full `npm run ci` on the shared machine; instead I inspected the coordinator's full CI run on `fcae510` and ran targeted verification:

1. **Coordinator full CI E2E report (`test-results/playwright-report.json`, `2026-12-07T20:15:59Z`, duration `412.0 s`):**
   - `177 passed`, `4 skipped` (reasoned WebKit capabilities/offline skips in `harness.spec.ts` and `shell.spec.ts`), **`7 failed`** — every project running `e2e/library-layout.spec.ts` failed the R10 `72×44` window-controls gate (Issue 1).
   - `e2e/library-core.spec.ts` passed **10/10** across `webkit-landscape`, `webkit-portrait`, and `chromium-landscape` (`30/30` total), including the seeded 1,000-notebook virtualised scroll-and-open test.
   - `e2e/editor-core.spec.ts` and `e2e/editor-lifecycle.spec.ts` passed across all 8 projects.
2. **`npm run check:bundle` (on `dist/` from `fcae510`):**
   ```text
   ---------------------------------------------------------------------------------------------------
   Budget Metric                        | Measured           | Limit            | Status
   ---------------------------------------------------------------------------------------------------
   Initial JS (library entry, gzip)     | 179.6 KB           | <= 200.0 KB      | PASS
   Editor chunk JS (gzip)               | 50.0 KB            | <= 250.0 KB      | PASS
   Precache raw total (221 files)       | 4.60 MB            | <= 12.00 MB      | PASS
   ---------------------------------------------------------------------------------------------------
   ```
   *(The author's note recorded `174.9 KB` before B1b merged; adding B1b's editor registries/route to `compose.ts` raised initial JS by `4.7 KB` to `179.6 KB`, still `20.4 KB` below the `200.0 KB` ceiling.)*
3. **Vitest unit/component suites (`18.63 s`):** `scripts/check-bundle.test.ts`, `src/app/library/*.test.{ts,tsx}`, `src/app/shell.test.tsx`, `src/app/services/services.test.tsx`, `src/app/services/device/device.test.ts`, `src/ui/strings/strings.test.ts`, `src/ui/strings/noLiterals.test.ts` — **9/9 files (`70/70` tests) PASS**.

---

## Probe table

| # | Property | Probe (my own) | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1 | **R8 `check:bundle`:** static closure of `src/app/library/index.tsx` unioned into `initialJsFiles` without duplicates; missing/renamed entry fails closed while `src/app/library/` has files; editor handling unchanged; initial JS ≤ 200 KB gz | `__probe__node.test.ts` P1 on production `dist/` + `scripts/check-bundle.test.ts` | `ok: true`, deduplicated `Set`, `<= 204,800 B` gz; missing entry fails with `LIBRARY_ROUTE_ENTRY` | `179.6 KB` gz (`editor: 50.0 KB` gz), `Set` deduplicated, missing entry fails closed | **OK** |
| P2 | **R1 entry & lazy loading:** `compose.ts` uses literal `import('@/app/library')`; zero static imports outside `src/app/library/` | `git grep "app/library"` across repo | Only `compose.ts` dynamic `import()`s, `README.md`, `check-bundle` | Only `compose.ts:123` (`import('@/app/library')`) and `compose.ts:127` (`import('@/app/library/trash')`) | **OK** |
| P3 | **R4 action handlers:** no global `keydown`/`keyup` listener in `src/app/library`; `getLibraryActionHandlers()` null before mount & after unmount (incl. `StrictMode`), non-null while mounted; direct `focusSearch`, `toggleSidebar`, `quickNote` calls work | `git grep -in "keydown\|keyup" src/app/library` + `__probe__ui.test.tsx` P2 under `<StrictMode>` | Only widget-local `onKeyDown` (tree arrow keys, search `Escape`); `null → handlers → null`; all 3 methods work | Verified: `focusSearch` focuses `<input type="search">`, `toggleSidebar` sets `library.sidebarCollapsed=true`, `quickNote` navigates to `#/n/<id>` | **OK** |
| P4 | **R5 purge paths:** Delete now, Empty Trash, and `runTrashExpirySweep` run `markPurged → flush → purgeLocal`; `DocInUseError` skips cleanly and next `runTrashExpirySweep` finishes it; sibling `createTestServices` sharing IDB + broadcast drops card; no `watchPurgedNotebook`; lazy `emptyTrash` storageAction in `compose.ts` | `__probe__node.test.ts` P3 (`onBeforeFlush` + `markPurged` order spy, retained doc + 2nd `runTrashExpirySweep`) + `__probe__ui.test.tsx` P3 (2 `createTestServices` on shared IDB/hub + `StorageFullSheet` Empty Trash) + `git grep watchPurgedNotebook` | Exact order `['markPurged', 'flush']` before `purgeLocal` deletes `docs`/`ops`/`sync`; `DocInUseError` skipped then purged on 2nd sweep; card removed in Tab 1; 0 matches for `watchPurgedNotebook` | All held; Tab 1 card dropped live on Tab 2 purge; `StorageFullSheet` Empty Trash emptied `lib` trash | **OK** (author missed sibling-tab test — Issue 10) |
| P5 | **LIB-5 Quick note:** tap → `#/n/<id>` in ≤ 300 ms, no modal/dialog, dated title from `library.quickNoteTitle`, uses `prefs.defaults` with documented `A4`/`lined`/`white` fallback | `__probe__node.test.ts` P2 (fallback + custom `612×792`/`grid`/`ivory` persisted to `nb:<id>` + 1 page) + `e2e/library-core.spec.ts` `[LIB-5]` | ≤ 300 ms, 0 dialogs, `Quick note – <date>`, `nb:<id>` meta & page 1 durable | Passed in all 3 E2E browsers and node/UI probes | **OK** |
| P6 | **LIB-4 30-day expiry & Trash:** `29d 23h` kept, `30d + 1m` purged from IDB `docs`/`ops`/`sync`, future `deletedAt` kept; countdown text & `warning` (> 3 d) / `danger` (≤ 3 d) tones; restore to active folder vs deleted/purged folder → root | `trash.test.ts`, `library-core.spec.ts` (`page.clock`), `__probe__node.test.ts` P5, `__probe__b9_part2.spec.ts` | Kept at `29d 23h` & future `deletedAt`; purged at `30d + 1m`; `4d` = `warning`, `3d` = `danger`; restores & toasts accurate | Functional logic & tones all match spec; `#/trash` fails axe `label-content-name-mismatch` on `"Delete now"` button | **DEFECT** (a11y: Issue 4) |
| P7 | **R7 Covers:** 6 ids map to existing tokens (no token edits); persisted as `{ kind: 'page1' } \| { kind: 'palette', id }`; unknown value renders as `page1` and is never written back | `__probe__node.test.ts` P5 + `__probe__ui.test.tsx` P3 (star notebook with `{ kind: 'future', v: 9 }`) | 6 ids match spec; `{ kind: 'future', v: 9 }` untouched in `lib` after UI update | Verified (`COVERS.ivory` relies on `data-paper="ivory"` in `CoverPreview` — Nit 11) | **OK** |
| P8 | **Layouts `320–1366 pt`, R10 geometry & F2:** `@layout` (320, 507, 1024, 1366) + 820/1180, zero overflow at 320, drawer focus trap & Escape, compact m6 breadcrumbs, `44×44 pt` targets, 200% text | CI `library-layout.spec.ts` report + `__probe__b9.spec.ts` across 1180 & 320 on menus, Create sheet, Rename, Tags, Delete folder, Trash | 0 R10 errors, 0 px overflow, m6 drops redundant folder crumb at compact | Compact m6 breadcrumb (`["All notebooks"]`) & 200% text overflow (`0 px`) pass, **but**: (1) `Sidebar` overlaps `72×44` at all 7 widths; (2) open `ContextMenu` crushes `.content` to `191 px` at 320 & violates `20 pt` edge bands; (3) `NewNotebookSheet` radios are `20×20 px` (`hit<44`) | **DEFECT** (Issues 1, 2, 6) |
| P9 | **Axe in light & dark themes:** All notebooks, nested folder, Trash, Create sheet, Rename/Tags/Delete dialogs; tree roles; card stretched open target (`m4`) | `__probe__b9.spec.ts` & `__probe__b9_part2.spec.ts` (`AxeBuilder` WCAG 2.2 AA + best-practice, light & dark) | 0 violations across all surfaces; valid `tree`/`treeitem`; `m4` stretched link + independent `44×44` options button | `m4` card open target, Create sheet, Rename, Tags & Delete dialogs are axe-clean; **nested folder in `Sidebar` fails `aria-required-children` (critical)** and **`#/trash` fails `label-content-name-mismatch` (serious)** | **DEFECT** (Issues 3, 4) |
| P10 | **R3 device-only state & boundaries:** `view`, `sort`, `sidebarCollapsed`, `recents` (max 50, Library opens only), `recoveredDismissed` in `keys.ts` B9 block, never in `prefs`; zero forbidden imports or new deps; strings have `// src:` comments | `__probe__node.test.ts` P5 (55 opens → 50 recents, `prefs` untouched), `git grep` boundaries, `strings.test.ts`, `noLiterals.test.ts`, `device.test.ts` | Capped at 50, `prefs` null, 0 boundary violations, 0 inline literals, all added keys provenance-commented | All held (`device.test.ts` & `test/services.ts` merge resolution clean) | **OK** |
| P11 | **B11w rulings (1–5):** no `registerSyncIndicatorSlot`; `library.sync` in `SlotMap` B9 block; renders `sidebarRow` (footer), `chipFull` (≥ 744 collapsed), `icon` (< 744); null fill leaves 0 empty header wrappers; `restore.ts` pure & used by Trash UI; all toasts via `showToast` | `git grep` + `__probe__ui.test.tsx` P6 (1180, 820, 375 + null fill child count) + `trash.test.ts` | Exact presentations; `actionsDiv.children.length === 2` & `lockupDiv.children.length === 1` with null fill; 0 `ToastPill` in `src/app/library` | Runtime behaviour matches every clause; `Library.test.tsx` omitted the header & null-fill unit assertions | **PARTIAL** (missing unit test — Issue 10) |
| P12 | **Post-merge B1b + B9 integration:** open notebook from Library → Editor mounts → Back returns to exact Library view; sibling-tab purge closes open Editor to `#/` | `__probe__b9_part2.spec.ts` (`#/?folder=<id> → #/n/<id> → Back`, `#/starred → #/n/<id> → Back`, and 2-page live purge while `#/n/<id>` open) | Back returns to `#/?folder=<id>` and `#/starred`; sibling purge navigates open Editor to `#/` | Sibling-tab purge closes Editor to `#/` (**OK**), **but Editor Back always navigates to `#/`** (`EditorScreen.tsx:126`) | **DEFECT** (Issue 5) |
| P13 | **U1 deep-link spec edit:** check whether removing `#/folder/f-1`, `#/search?q=calc`, and `#/trash` in `e2e/u1-a11y-and-shell.spec.ts` is legitimate or weakened | `__probe__b9.spec.ts` `PROBE_DEEP_LINKS` + `src/app/router/routes.ts` | Only routes now registered by B9 should be removed | `#/trash` now renders `<h1>Trash</h1>` (legitimate removal), **but `#/folder/f-1` and `#/search?q=calc` are invalid path shapes** (ADR-0002 §4 uses `#/?folder=` & `#/?q=`) that still normalize/redirect to `#/` | **DEFECT** (minor test weakening — Issue 9) |

---

## Issues (most severe first)

### 1. [blocker] `Sidebar` violates top-left `72×44 pt` window-controls clearance at every width, failing all 7 projects in `e2e/library-layout.spec.ts`
- **Where:** [Library.module.css:421-463](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/Library.module.css#L421-L463) (`.sidebar`, `.sidebarNav`, `.sidebarBrand`) and [Sidebar.tsx:111-118](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/Sidebar.tsx#L111-L118) (`Sidebar`).
- **What is wrong:**
  - In commit `895761c`, the builder removed the duplicate `Wordmark` from `Sidebar` without keeping top-left clearance (`top: 52 pt` in `01-library.md` §2 / `components.md` §4.1, or `72×44 pt` window-controls inset per ADR-0006 §6).
  - At `≥ 1024 pt` (`sidebarPinned`), `.sidebarNav` has `padding: var(--size-edge-band)` (`20 px`), placing `<SearchField>` (`"Search notebooks"`) at `(57, 21)` inside the `72×44` window-controls box.
  - At `< 1024 pt` (overlay drawer), `.sidebarBrand` has `justify-content: space-between` with `<IconButton label="Close sidebar">` as its sole child, placing `"Close sidebar"` at `(20, 20)` directly under the top-left window controls.
  - Line 429 also writes `border-inline-end: 1px solid var(--glass-border)`, which expands to invalid CSS (`1px solid 1px solid rgba(...)`) because `--glass-border` is already a full border shorthand (`tokens.css:103`), causing the browser to drop the border.
  - *(Why the builder's single-spec check missed this: Playwright serves `dist-e2e/`, and `dist-e2e/` was not rebuilt with `npm run build:e2e` after `895761c` edited `Sidebar.tsx`.)*
- **Evidence:** Coordinator CI `test-results/playwright-report.json`: 7/7 `e2e/library-layout.spec.ts` runs failed (`win-ctrl "Search notebooks" [57.5,21.5] overlaps 72x44` on `webkit-landscape`, `chromium-landscape`, `webkit-pro13`, `webkit-1024`; `win-ctrl "Close sidebar" [20.0,20.0] overlaps 72x44` on `webkit-portrait`, `webkit-split`, `webkit-slim`).
- **Suggested fix:** Set `padding-block-start: calc(var(--size-window-controls-h) + var(--space-2))` (`52 px`) on `.sidebarNav` (or inset the pinned sidebar `top: 52px; bottom: 24px; inset-inline-start: 20px; border-radius: var(--radius-xl)` per `01-library.md` §2), align `.sidebarBrand` to `flex-end` so `"Close sidebar"` sits at the inline-end of the drawer, and fix line 429 to `border-inline-end: var(--glass-border)` (or `1px solid var(--border-glass)`). Rebuild `dist-e2e` before running single-spec Playwright checks.

### 2. [major] Library menus (`+ New`, `…`, `Sort`, card/folder `Options`) render `ContextMenu` bare as a flex column inside `.shell`, crushing page layout and violating 20 pt edge bands
- **Where:** [index.tsx:178](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/index.tsx#L178), [index.tsx:1372-1381](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/index.tsx#L1372-L1381) (`Library`).
- **What is wrong:** U1's `ContextMenu` (`Overlays.module.css:143`) is a non-positioned menu surface meant to be hosted inside `<Popover>` (at `medium+`) or `<Sheet detent="medium" compact>` (at `compact`), as `MoreMenu.tsx` does. `Library` renders `<ContextMenu>` directly inside `<div className={styles.shell}>` (`display: flex`). Opening any menu:
  1. Pushes `.content` aside as a flex sibling: at `320×800`, `.content` shrinks from `320 px` to **`191.0 px`**; at `1180×820`, from `912 px` to **`656 px`**.
  2. Renders the menu at `y = 0, right = vw` regardless of which card or toolbar button opened it, violating the 20 pt top and right edge bands (`[931.0, 7.0, 1173.0, 51.0]` at 1180; `[198.0, 7.0, 313.0, 51.0]` at 320).
  3. Renders no backdrop, so tapping outside clicks straight through onto underlying notebook cards.
- **Evidence:** Playwright probe `PROBE_MENU_1180` and `PROBE_MENU_320`.
- **Suggested fix:** Capture `{ target, anchorRect: event.currentTarget.getBoundingClientRect() }` when opening `'new'`, `'more'`, or card/folder options, and render `<ContextMenu inline ... />` inside U1's `<Popover open anchorRect={menu.anchorRect} title={menuTitle} showHeader={false} compact={compact} hand={services.device.get('handedness')} onClose={() => setMenu(null)}>`. Also split `'more'` into labelled groups (`Sort`, `View`, `Actions`) using `ContextMenuGroup` for scannability.

### 3. [major] Nested folders in `Sidebar` fail WCAG 1.3.1 axe (`aria-required-children`, critical) and break single-tab-stop tree navigation
- **Where:** [Sidebar.tsx:148-210](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/Sidebar.tsx#L148-L210) (`Sidebar`).
- **What is wrong:** Inside `<div role="tree">`, each `.treeRow` has `role="presentation"` and renders `<button role="treeitem">` **plus**, whenever `hasChildren` is `true`, a sibling `<IconButton>` (`role="button"`, `tabIndex=0`) for expand/collapse. Because `role="presentation"` exposes both children directly to `role="tree"`, `role="tree"` owns a `button` child, triggering a **critical** axe `aria-required-children` violation whenever any nested folder exists (`LIB-1`) and inserting extra Tab stops into the roving-tabindex tree. `e2e/library-layout.spec.ts` missed this because it seeded only a single top-level folder (`hasChildren === false`).
- **Evidence:** Playwright probe `PROBE_NESTED_TREE_AXE` with `ParentFolder > ChildFolder`: `[{"id":"aria-required-children","impact":"critical","help":"Certain ARIA roles must contain particular children","nodes":["<div role=\"tree\" ...>"]}]`.
- **Suggested fix:** Keep only `role="treeitem"` elements inside `role="tree"`. Render a decorative chevron `<span className={styles.treeDisclosure} aria-hidden="true" onClick={(e) => { e.stopPropagation(); toggle(folder.id); }}>` (`≥ 44×44` hit zone) inside the `role="treeitem"` button so pointer users keep 1-tap expand/collapse while keyboard/assistive users use standard WAI-ARIA `ArrowRight`/`ArrowLeft` on the `treeitem` (`Sidebar.tsx:86-93`). Seed at least one nested child folder in `e2e/library-layout.spec.ts`.

### 4. [major] `#/trash` fails WCAG 2.2 SC 2.5.3 (`label-content-name-mismatch`, serious) in light and dark themes
- **Where:** [en.ts:928](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/ui/strings/en.ts#L928) (`'library.deleteNowA11y'`) and [index.tsx:1115-1124](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/index.tsx#L1115-L1124) (`Library`).
- **What is wrong:** Each trashed item's destructive button displays visible text `"Delete now"` (`library.deleteNow`), but sets `aria-label={t('library.deleteNowA11y', { title: name })}` → `"Delete <title> now"`. Splitting `"Delete"` and `"now"` with `<title>` violates WCAG 2.2 SC 2.5.3 (Label in Name) and D2f Ruling R6 ("accessible names begin with the visible text"), breaking Voice Control `"Tap Delete now"` commands and failing axe.
- **Evidence:** Playwright probe `PROBE_TRASH_320`: `[serious] label-content-name-mismatch: Elements must have their visible text as part of their accessible name (targets: button[aria-label="Delete TrashedSample now"])` in both light and dark modes.
- **Suggested fix:** Change `'library.deleteNowA11y'` to `'Delete now: {title}'` (or `'Delete now, {title}'`, matching U1's comma pattern in `SyncStatusIndicator`) so the accessible name begins verbatim with `"Delete now"`. Add `#/trash` (with at least one trashed item) to the light/dark axe suite.

### 5. [major] [Integration: B1b + B9] Editor Back button hardcodes `router.navigate({ kind: 'library' })` instead of `router.back()`, losing the active Library folder/filter view
- **Where:** [EditorScreen.tsx:124-128](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/editor/EditorScreen.tsx#L124-L128) (`activate` in `NotebookEditor`, owned by B1b; surfaced by the B9 post-merge check).
- **What is wrong:** `B9.md` ("Coordinator post-merge check (B1b + B9)") specifies: *"open notebook → editor mounts → Back returns to the exact Library view"*. U1's `router.back()` (`src/app/router/router.ts:178-183`) already persists `lastLibraryHash` in `history.state` and returns from `'editor'` to the exact prior Library route (`#/?folder=<id>`, `#/starred`, `#/recent`, `#/tag/<id>`, `#/?q=<term>`). However, `EditorScreen.tsx:126` calls `router.navigate({ kind: 'library' })`, resetting the student to root `All notebooks` (`#/`) every time they close a note. (Sibling-tab purge in `EditorScreen.tsx:63` rightly uses `router.navigate({ kind: 'library' }, { replace: true })`.)
- **Evidence:** Playwright probe `PROBE_EDITOR_BACK`:
  - Opened notebook from `#/?folder=xaNXm_7hJE1-us13`, tapped `"Back to Library"` → landed on `#/`.
  - Opened notebook from `#/starred`, tapped `"Back to Library"` → landed on `#/`.
- **Suggested fix:** Coordinator follow-up in `src/app/editor/EditorScreen.tsx:126` (outside B9's allowed paths): replace `router.navigate({ kind: 'library' })` with `router.back()`, and add an E2E check opening a notebook from a nested folder and clicking Back.

### 6. [minor] `NewNotebookSheet` radio inputs are `20×20 px`, failing R10 `expectGeometryPass` (`hit<44`)
- **Where:** [NewNotebookSheet.tsx:192-223](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/NewNotebookSheet.tsx#L192-L223) (`NewNotebookSheet`) and [Library.module.css:619-630](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/Library.module.css#L619-L630) (`.choices input`).
- **What is wrong:** `.choices label` is `min-height: 44px`, so label clicks have a 44 pt height, but `.choices input` sizes the `<input type="radio">` itself at `20×20 px`. `e2e/support/geometry.ts` (`INTERACTIVE_SEL`) measures every visible `<input>` directly and fails with 9 `hit<44 "" (20.0x20.0)` errors whenever `NewNotebookSheet` is open. Also, `<fieldset role="radiogroup">` on a native `<fieldset>` with `<legend>` should either omit `role="radiogroup"` or pair `role="radiogroup"` with `aria-labelledby` on the legend.
- **Evidence:** Playwright probe `PROBE_CREATE_SHEET_320`: `errors: ['hit<44 "" (20.0x20.0) @ 320x800' × 9]`.
- **Suggested fix:** Either style `.choices label { position: relative; min-width: 44px; min-height: 44px; }` with `.choices input { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; margin: 0; opacity: 0; cursor: pointer; }` and a visible selected pill state, or render `<button role="radio" aria-checked={...}>` pills (`min-height: 44px; min-width: 44px`). Run `expectGeometryPass` on the open Create sheet.

### 7. [minor] Read-only library state (`D4`) renders a plain `<p>` instead of U1's `SafetyBanner` and `state.readOnlyBanner`
- **Where:** [index.tsx:1006-1011](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/index.tsx#L1006-L1011) (`Library`) and [en.ts:974](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/ui/strings/en.ts#L974) (`'library.readOnlyLibrary'`).
- **What is wrong:** `B9.md` §3 (line 90) and `Wave-1 names used` (line 327) specify showing `state.readOnlyBanner` via U1's `SafetyBanner` when `services.model.isReadOnly('lib')` is true. `Library` instead renders `<p className={styles.readOnly}>` without `role="status"` or `SafetyBanner` anatomy.
- **Suggested fix:** Render `<SafetyBanner variant={{ kind: 'notice', id: 'library.readOnly', tone: 'info', icon: 'lock', title: t('state.readOnlyBanner'), body: t('state.readOnlyBody') }} />`.

### 8. [minor] Quarantined-notebook badge opens a modal `Sheet` instead of an anchored `Popover`
- **Where:** [index.tsx:895-918](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/index.tsx#L895-L918) (`renderPanel` case `'quarantine'`).
- **What is wrong:** `B9.md` §6 (line 180) and `01-library.md` §4.2 specify a **popover** (`sync.quarantinedTitle`/`Body` + `sync.retryNow`) anchored to the `"Sync issue"` chip, rather than a full modal `Sheet` at regular/expanded widths.
- **Suggested fix:** Pass the chip button's `AnchorRect` from `NotebookCard` and render U1's `<Popover>` (which automatically presents as a medium bottom `Sheet` at `compact`).

### 9. [minor] `e2e/u1-a11y-and-shell.spec.ts` edit unnecessarily dropped `#/folder/f-1` and `#/search?q=calc` alongside `#/trash`
- **Where:** [e2e/u1-a11y-and-shell.spec.ts:288-295](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/e2e/u1-a11y-and-shell.spec.ts#L288-L295).
- **What is wrong:** Removing `'#/trash'` from U1's unregistered-route redirect loop is legitimate because `#/trash` is now a registered Library route whose `<h1>` is `"Trash"`. However, `'#/folder/f-1'` and `'#/search?q=calc'` are **not** valid B9 routes (ADR-0002 §4 uses `#/?folder=f-1` and `#/?q=calc`); `parseHashDetailed` in `src/app/router/routes.ts:227` still treats both as unknown/garbage hashes and normalizes them to `#/` (`<h1>All notebooks</h1>`). Dropping them slightly weakened U1's legacy/garbage hash normalization test, and `e2e/u1-a11y-and-shell.spec.ts` is outside B9's allowed path list.
- **Evidence:** Playwright probe `PROBE_DEEP_LINKS`: `{"#/folder/f-1":{"hash":"#/","h1":"All notebooks"},"#/search?q=calc":{"hash":"#/","h1":"All notebooks"},"#/trash":{"hash":"#/trash","h1":"Trash"}}`.
- **Suggested fix:** Restore `'#/folder/f-1'` and `'#/search?q=calc'` to the redirect loop in `e2e/u1-a11y-and-shell.spec.ts`, removing only `'#/trash'`.

### 10. [minor] Specified unit and E2E tests missing or incomplete
- **Where:** [Library.test.tsx](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/Library.test.tsx), [trash.test.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/trash.test.ts), [library-core.spec.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/e2e/library-core.spec.ts), [library-layout.spec.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/e2e/library-layout.spec.ts).
- **What is wrong:**
  1. **B11w Amendment 4 (`Library.test.tsx:325`):** Tests `library.sync` only in the sidebar footer (`sidebarRow`); omits the header presentations (`chipFull` at ≥ 744 pt with sidebar collapsed, `icon` below 744 pt) and omits asserting that a fill returning `null` leaves no gap or wrapper in the header.
  2. **Sibling-tab purge & `DocInUseError` sweep retry (`trash.test.ts:98`, `Library.test.tsx`):** Omits the specified unit test where a purge in a second `createTestServices` sharing IDB + broadcast drops the card in the first (`B9.md` line 239); `trash.test.ts:112` finishes a `DocInUseError` skip via `deleteFromTrash` instead of a second `runTrashExpirySweep`.
  3. **Duplicate & E2E coverage gaps (`Library.test.tsx:218`, `library-core.spec.ts`):** Unit test checks only `copy?.title` without verifying `recordingId` preservation or edit isolation; `[LIB-2]` E2E omits notebook rename, move, and duplicate/isolate edits; `[LIB-3]` E2E omits `#tags` add/remove/filter; `[SYNC-3]` E2E tests only `Recovered` and omits the 3 problem badges.
  4. **Layout/axe surface coverage (`library-layout.spec.ts`):** Checks only root `All notebooks` with a single flat folder — omits nested folders, `#/trash`, `NewNotebookSheet`, and the Rename/Tags/Delete dialogs in light & dark (`B9.md` line 267).
- **Suggested fix:** Add these cases (all proven in `/tmp/nen-b9r/__probe__*`) to `Library.test.tsx`, `trash.test.ts`, `library-core.spec.ts`, and `library-layout.spec.ts`.

### 11. [nit] `COVERS.ivory` depends on callers setting `data-paper="ivory"` externally
- **Where:** [covers.ts:5](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/covers.ts#L5) and [NewNotebookSheet.tsx:65](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/NewNotebookSheet.tsx#L65).
- **What is wrong:** `COVERS.ivory.color` is `'var(--paper-surface)'`, which resolves to `#ffffff` (`white`) unless `data-paper="ivory"` is set on the element (as `CoverPreview` does). A future consumer (such as B4 thumbnails) reading `COVERS[id].color` alone would get white instead of `#faf6ee`.
- **Suggested fix:** Include `paper: 'ivory'` on `COVERS.ivory` in `covers.ts` so the attribute requirement is explicit in the type.

### 12. [nit] List view omits folder pill and multi-select uses `square` icon outside `iconography.md` §2
- **Where:** [NotebookCard.tsx:119,133](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/NotebookCard.tsx#L119).
- **What is wrong:** `01-library.md` §4.1 lists a folder pill on List view rows, which `NotebookCard` (`data-view="list"`) omits; multi-select unchecked state uses `<Icon name="square">` (present in `lucideMap.ts`, though `iconography.md` §2 lists `check`/`circle-check`).
- **Suggested fix:** Optionally pass `folderName` to `NotebookCard` in `list` mode when viewing cross-folder collections (`All notebooks`, `Starred`, `Recent`, Search).

### 13. [nit] `docs/notes/B9.md` omits screenshot list, full added-keys list, and R8 diff summary
- **Where:** [B9.md:34-72](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/docs/notes/B9.md#L34-L72).
- **What is wrong:** `docs/task-specs/B9.md` ("Hand-off extras") asks for inspected `.shots/B9/` filenames in the feature table, the full list of added `en.ts` keys, and the R8 `check-bundle` diff/breakdown.
- **Suggested fix:** Update `docs/notes/B9.md` after fixing Issues 1–4 and inspecting fresh `.shots/B9/` captures.

**Counts:** 1 blocker, 4 major (one in B1b surfaced by B9 post-merge integration), 5 minor, 3 nits.

---

## Deliverables, rulings & amendments audit

- **Deliverable 1 (Screen entry, router wiring, `EmptyLibrary` removal):** **Done.** `src/app/library/index.tsx` registered via literal `import('@/app/library')` in `compose.ts:122-125`; `router.setFolderParentLookup` wired at `compose.ts:154-158`; `EmptyLibrary.{tsx,module.css}` deleted and `LibraryRootHeader` preserved; `e2e/shell.spec.ts` green.
- **Deliverable 2 (Views, sidebar, `library.sync`, responsive width classes):** **Partly done.** All 6 views, collapsible ≥ 5-level folder tree, `#Tags`, `library.sync` slot, and m6 compact breadcrumb drop work, **except** top-left `72×44` clearance in `Sidebar` (Issue 1), nested-folder `role="tree"` ARIA children (Issue 3), and bare `ContextMenu` layout (Issue 2).
- **Deliverable 3 (Notebook & folder CRUD, covers, Quick note, multi-select):** **Done**, with minor UI defects on `NewNotebookSheet` 20 px radio inputs (Issue 6) and `D4` read-only banner component (Issue 7). `createNotebook` durably flushes `nb:<id>` meta + page 1 before publishing in `lib` and properly releases `docStore` refcount; `duplicateNotebooks` uses `copyNotebookWithNewIds` with `origin: 'local'`, preserving `recordingId` keys and isolating stroke edits; circular folder moves are rejected inline via `canMoveFolder` + accessor check.
- **Deliverable 4 (Sort, Grid/List, device-only persistence):** **Done.** All 5 keys live in B9's block of `keys.ts` (mirrored in `src/test/services.ts` and cleanly merged with B1b in `fcae510`); `compareNotebooks` uses `Intl.Collator('en', { numeric: true, sensitivity: 'base' })` with `(order, id)` tie-break and passes fast-check strict weak ordering.
- **Deliverable 5 (Trash, 30-day wall-clock expiry, `restore.ts`, toasts, purge):** **Done**, except the `"Delete now"` `aria-label` mismatch (Issue 4). `runTrashExpirySweep` is single-flight, idempotent, runs once on mount and on `#/trash` entry, respects `isTrashExpired` (including future `deletedAt` clock skew), runs `markPurged → flush → purgeLocal`, and skips cleanly on `DocInUseError` while retaining the ID in `pending` so the next sweep (or boot `reconcilePurges`) finishes it.
- **Deliverable 6 (Cards, badges, Recovered):** **Done**, with minor `Sheet`-vs-`Popover` deviation on `quarantine` (Issue 8). Stretched link `openTarget` (`::after { inset: 0 }`) + `z-index: 1` `44×44` `"Options for {title}"` (`m4`), `white-space: nowrap` meta (`m6`), solid opaque badge chips (`n3`), all 3 problem badges, and `Recovered` + `Keep` work.
- **Deliverable 7 (Search `?q=` & `actions.ts` seam):** **Done.** `?q=` syncs with URL, `Escape`/clear restores `searchOrigin`, debounced polite count announces via `useAnnounce()`, `registerLibrarySearchProvider` and `getLibraryActionHandlers` seams are clean.
- **Deliverable 8 (Bundle R8, virtualisation, strings):** **Done.** `scripts/check-bundle.ts` mirrors editor handling cleanly (`179.6 KB` ≤ `200 KB` gz); dependency-free `VirtualCollection` windows above `100` items while keeping the focused offscreen `<li>` mounted for keyboard focus; all 54 added `en.ts` keys sit inside `// region B9` with `// src:` comments and pass `strings.test.ts` + `noLiterals.test.ts`.
- **Rulings R1–R8 & B11w Amendments 1–5:** All implemented in runtime code; Amendment 4's header and null-fill unit tests are missing from `Library.test.tsx` (Issue 10).

## View on author's deviations & coordinator merge resolution

1. **`preloadScreen('library')` in `src/app/router/screenRegistry.tsx` & `compose.ts`:** Touching `screenRegistry.tsx` stepped outside `B9.md` allowed paths, **but I recommend keeping it**. Because `compose()` already awaits IndexedDB boot before first render, preloading the home screen chunk inside `compose()` eliminates a blank `<DelayedScreenFallback>` tick on cold boot while preserving Rollup chunk splitting and R8 `check:bundle` accounting (`findLibraryManifestKey` still finds the dynamic entry in `.vite/manifest.json`). Note: `resetScreens()` clears the `screens` map so tests start clean.
2. **Edits to `shell.test.tsx`, `services.test.tsx`, `device.test.ts`, and `src/test/services.ts`:** Legitimate and necessary adaptations to B9 registering `'library'`, registering `'emptyTrash'`, and filling `// region B9` in `keys.ts` (per `_build-common.md` "Shared files").
3. **Coordinator merge resolution in `fcae510` (`device.test.ts` and `src/test/services.ts`):** Verified line by line and tested green (`device.test.ts` 6/6 PASS). Both `B1b` (`editor.lastView`) and `B9` (5 `library.*` keys) are in `FILLED_OWNER_BLOCKS`, `EXPECTED_B2W_KEYS` + filled keys order matches `DEVICE_KEY_SPECS`, and `TestServices` remains mutually assignable with `AppServices`.
4. **`Scratch` state holder in `useState` (`src/app/library/index.tsx:123`):** Acceptable workaround for `react-hooks/refs`, though standard `useRef` accessed only inside effects and event handlers is idiomatic.
5. **U1 deep-link spec edit (`e2e/u1-a11y-and-shell.spec.ts`):** Partly legitimate (`#/trash`), partly unnecessary (`#/folder/f-1`, `#/search?q=calc`) — see Issue 9.

---

## Checked and fine

- **Data durability & refcount safety:** `createNotebook` opens `nb:<id>`, writes `ensureMeta` + page 1 with `'local'` origin, awaits `docStore.flush()` before creating the `lib` entry, and releases `nb:<id>` in `finally` (no leaked refcount blocking subsequent `purgeLocal`).
- **Folder graph & sort convergence:** `projectFolders` delegates to B2's `resolveFolderCycles`, breaking cycles deterministically (greatest ID to root); fast-check properties prove finite trees/breadcrumbs on arbitrary cyclic/dangling graphs, replica convergence, and strict weak ordering across all 6 sort configurations.
- **Purge safety (D8):** `deleteFromTrash` compares `deletedAt.ms` and `deletedAt.counter` against the confirmed snapshot so restoring and re-trashing an item never allows a stale confirmation to purge the newer deletion. Destructive `Dialog`s (`Delete folder`, `Delete now`, `Empty Trash`) use `role="alertdialog"` and focus `Cancel` initially.
- **Sibling-tab live reactivity:** Both `Library` (`lib.observe` → `readLibrary`) and B1b's open `EditorScreen` (`watchNotebook` → closes to `#/` on sibling purge) react immediately over `nen-docs` broadcast without reload.
- **Boundaries & hygiene:** Zero imports from `src/app/editor`, `src/engine`, `src/sync`, or `src/features/*`; zero new npm packages; zero inline UI string literals or raw hex colours.

## Unverified

- **Real iPad hardware & iPadOS Safari / standalone PWA:** Apple Pencil Scribble inside `TextField`/`SearchField`, real iPadOS 26/27 window traffic-light overlay geometry, real VoiceOver rotor/announcement phrasing, and real 120 Hz scroll frame times on 1,000+ notebooks with live thumbnails (B4/Q1/H1).
- **Pointer drag-and-drop E2E:** Drag handlers (`onDragStart`/`onDragOver`/`onDrop`) are wired with 1-tap `Move to folder…` parity, but HTML5 drag-and-drop on touch iPadOS WebKit and E2E pointer-drag are **unverified**.

---

## Re-check (2026-12-07)

RE-CHECK: FIX NEEDED

- **Commit checked:** `4ed123a` on `Kav-1n/b9-library`. That is eight fix commits after `cff7465` (`a906df0`, `9f7b7aa`, `293bfb9`, `31d8e9e`, `78680a0`, `778dc34`, `02e35e3`, `4ed123a`) and two merges of the integration branch: `560f851` (docs only, the rulings and briefs, before the fixes) and `2cb5762` (B14, CP-6).
- **Re-checker:** claude-opus-5-5 (Orca worker). The reviewer was gemini-4-carbon and the fixer gemini-4-neon.
- **Method:**
  - I read the rulings in `docs/task-specs/reviews/B9-fix.md`, the fixer's section "Review fixes (2026-12-07)" in `docs/notes/B9.md`, and every hunk of `git diff cff7465..4ed123a`.
  - **Mutation probes.** I restored the fix's source file byte-exact from `cff7465`, or reverted only the fix's hunk by hand where the old file carries other fixes (marked *hand*). Then I ran only the relevant test, ran `git restore`, and rebuilt `dist-e2e` at HEAD.
  - **Runs.** Targeted Playwright runs used `E2E_PORT=5879` and at most 2 workers. The layout spec went through `ci-slot.sh`.
  - **Probes.** I wrote four temporary measurement probes (`e2e/__probe__b9recheck{,2,3,4}.spec.ts`, now deleted). They covered geometry, hit-testing, focus order, and screenshots at 320, 820, 1180 and 1366 pt in light and dark.
  - **CI.** I read the fixer's CI #2 log.

### Verdict

The CI blocker (Issue 1) is fixed and the gate holds on every project. **10 of the 13 rulings are met in full.** Rulings 1 to 6 each have a test that fails on the old code. Ruling 8 does not.

**Three rulings are not met:**

- **Ruling 3:** the disclosure chevron is not a ≥ 44 × 44 pt hit zone.
  - Next to a long folder name it is 17–19 pt wide.
  - A tap on the chevron side of an expanded row opens the folder instead of collapsing it (N2).
- **Ruling 8:** the quarantine popover is correctly an anchored U1 `Popover`, but neither of its tests fails on the old `Sheet` code (N3).
- **Ruling 2:** in one clause it is not met. Menus are anchored `Popover`s (medium-detent `Sheet`s at compact), content width holds, the R10 gate and axe pass, and `Escape` returns focus. Two problems remain:
  - an outside tap leaves focus on `<body>` instead of on the invoking control (N4);
  - a menu that flips above its trigger floats up to 90 pt away from it (N1).

  Both causes are in U1's `Popover`/`Sheet`, which B9 may not edit. They need a coordinator exception or a U1 follow-up.

**New issues found by the re-check:** 0 blocker, 1 major (N1), 3 minor (N2, N3, N4), 4 nits.

**Engine, persistence and boot.** The fix commits change no file in `src/engine`, `src/storage`, `src/sync`, `src/app/services` or `src/app/compose.ts`.

### Rulings

Mutation probes ran on chromium-landscape unless another project is named.

| Issue | Ruling | Fix evidence (file, symbol) | Test | Mutation probe (old code → HEAD) | Result |
|---|---|---|---|---|---|
| 1 blocker: window controls | 1 | **Pinned panel:** `Library.module.css` `.sidebar` (425–451) is a sticky inset Lavender Glass panel. It uses `inset-block-start` and `margin-block` `calc(var(--size-window-controls-h) + var(--space-2))`, `margin-inline-start: var(--size-edge-band)`, a `var(--size-bottom-safe-min)` bottom, `--radius-xl`, `--glass-bg`, `--glass-backdrop` and `--shadow-glass`. `border: var(--glass-border)` is now valid, and the widths are `--size-sidebar-regular` and `--size-sidebar-wide`. **Drawer:** `.drawerScrim .sidebarNav` (592–597) adds top padding. **Lockup:** the `Sidebar.tsx` brand row (115) shows `Wordmark` plus `Close sidebar` at the inline end, and `LibraryRootHeader.tsx` has `pinned` and `showWordmark`. | `library-layout.spec.ts:24` (R10 gate including the 72 × 44 zone, every project) | `Library.module.css` and `Sidebar.tsx` from `cff7465`: **FAIL** on chromium-landscape at line 43 (`win-ctrl "Search notebooks" [57.0,21.0] overlaps 72x44`). **FAIL** on webkit-portrait at line 61 (`win-ctrl "Close sidebar" [20.0,20.0] overlaps 72x44`). PASS at HEAD. | **OK** |
| 2 major: menus | 2 | `index.tsx` hosts every menu in one U1 `<Popover anchorRect showHeader={false} compact hand>` around `<ContextMenu inline groups>` (1432–1455). The anchor `rectOf(event)` (102) is captured at 1022, 1034, 1191, 1333 and 1394. The `…` menu has the groups Sort, View and Actions. | `Library.test.tsx:359` (grouped menu; `Escape` closes and returns focus). `library-layout.spec.ts:24` (main width unchanged within 1 px with a menu open, the R10 gate and axe, every project). | `index.tsx` from `cff7465`: unit **FAIL** (`Unable to find role="dialog" name "Library options"`). E2E `:24` **FAIL** at line 73 (main width changed by 250.09 px). PASS at HEAD. | **NOT MET** (one clause, U1 cause): an outside tap drops focus to `<body>` (N4). A flipped menu is detached from its trigger (N1). |
| 3 major: tree | 3 | **Tree:** in `Sidebar.tsx` (149–206), `role="tree"` owns only `treeitem` buttons. **Keyboard:** `handleTreeKey` (67–103) gives one roving Tab stop with Up, Down, Home, End, Right and Left. Activating a collapsed parent expands it and never collapses it (187–190). **Chevron:** an `aria-hidden` `<span class=treeDisclosure>` calls `stopPropagation` and `toggle` (194–203). | `Library.test.tsx:376`. `library-layout.spec.ts:24` (3-level tree under axe and the R10 gate). | `Sidebar.tsx` from `cff7465`: unit **FAIL**. E2E `:24` **FAIL** at line 44 (`[critical] aria-required-children (targets: ._tree_…)`). PASS at HEAD. | **NOT MET**: the chevron's pointer hit zone is 17–19 pt wide next to a long name, not ≥ 44 × 44 pt (N2). |
| 4 major: `Delete now` name | 4 | `en.ts:683` `'library.deleteNowA11y': 'Delete now, {title}'` and `en.ts:739` `'library.removeTag': '#{tag}, remove tag'`. I checked every other B9 `aria-label` against its visible text; each name starts with the visible text. | `Library.test.tsx:254`. `library-core.spec.ts:375`. `library-layout.spec.ts:79` (`#/trash` with a trashed notebook and folder; axe in light and dark; the R10 gate). | `en.ts` line reverted by *hand*. Unit **FAIL** (no button "Delete now, Gone"). Core `:375` **FAIL** at line 391. Layout `:79` **FAIL** at line 97 (`[serious] label-content-name-mismatch` on `button[aria-label="Delete TrashedNote now"]` and `"Delete OldFolder now"`). PASS at HEAD. | **OK** |
| 5 major: Editor Back | 5 | `EditorScreen.tsx` `activate`: only the `back` branch changed, to `router.back()`. | `library-core.spec.ts:239` (nested folder, `#/starred`, cold deep link to `#/`) | `EditorScreen.tsx` from `cff7465`: **FAIL** at line 283 (received `#/` instead of `#/?folder=<id>`). PASS at HEAD. | **OK** |
| 6 minor: 20 px radios | 6 | `NewNotebookSheet.tsx:195,211`: `fieldset role="radiogroup"` with `aria-labelledby` pointing at the legend id. `Library.module.css` `.choices` (705–761): the whole pill is the hit area, the native radio stays focusable over it, and the selected state and focus ring are visible. | `Library.test.tsx:535`. `library-layout.spec.ts:79` (sheet open; the R10 gate and axe on every project). | Unit: `NewNotebookSheet.tsx` from `cff7465`, **FAIL**. E2E: `.choices` hunk reverse-applied by *hand*, `:79` **FAIL** at line 105 (9 × `hit<44 "" (20.0x20.0) @ 1180x820`). PASS at HEAD. | **OK** |
| 7 minor: read-only `<p>` | 7 | `index.tsx:1051–1060`: U1 `SafetyBanner`, `kind: 'notice'`, titled `library.readOnlyLibrary`. | `Library.test.tsx:349` | `index.tsx` from `cff7465`: **FAIL**. PASS at HEAD. | **OK** |
| 8 minor: quarantine Sheet | 8 | `index.tsx` `renderPanel`, `case 'quarantine'` (934–957): U1 `Popover` with the chip's `anchorRect` (1412). | `Library.test.tsx:432`. `library-core.spec.ts:436`. | `index.tsx` from `cff7465`: unit `:432` **passes on the old code**. E2E `:436` **passes on the old code** (2.7 s). | **NOT MET** (test only, N3). The code is right, but the flipped popover floats 182 pt from the chip (N1). |
| 9 minor: U1 deep links | 9 | `e2e/u1-a11y-and-shell.spec.ts` restores `'#/folder/f-1'` and `'#/search?q=calc'`; only `'#/trash'` stays removed. | `u1-a11y-and-shell.spec.ts:281` (13/13 at HEAD, see below) | Not applicable (test-only ruling). | **OK** (nit: one comment line also changed) |
| 10 minor: missing tests | 10 | **10.1** `Library.test.tsx:458`. **10.2** `Library.test.tsx:503`, and `trash.test.ts:98`, which now finishes with a second `runTrashExpirySweep` (112). **10.3** `trash.test.ts:179` (keeps `recordingId`, edits stay isolated); `library-core.spec.ts:158` (rename, move, duplicate), `:208` (tag add, filter, remove) and `:436` (three problem badges). **10.4** `library-layout.spec.ts:24` (nested tree, drawer, open menu) and `:79` (Trash, sheet, Rename, Tags and Delete, light and dark). | These are the tests. | Not applicable. | **OK** |
| 11 nit: ivory | 11 | `covers.ts:14` `ivory` carries `paper: 'ivory'`, typed at line 7. `CoverPreview` reads it (`NewNotebookSheet.tsx:66` `data-paper={spec.paper}`). | `Library.test.tsx:535` | `covers.ts` from `cff7465`: **FAIL**. PASS at HEAD. | **OK** |
| 12 nit: folder pill | 12 | `index.tsx:1356–1368` passes `folderName` only in cross-folder collections. `NotebookCard.tsx:138–145` renders `folderPill` in list view. The `square` icon stays. | `Library.test.tsx:535` | `NotebookCard.tsx` from `cff7465`: **FAIL** (no "Biology" pill). PASS at HEAD. | **OK** |
| 13 nit: note | 13 | `docs/notes/B9.md`, "Review fixes (2026-12-07)" (102–124). It lists the `.shots/B9/` files, the 56 B9 `en.ts` keys (region at lines 633–746) and the R8 `check-bundle` diff. | Not applicable. | Not applicable. | **OK** (nits: stale or inaccurate lines, see Nit 4) |

### Gate, layout spec and exceptions

**The gate is not weakened.**
- `git diff cff7465..4ed123a -- e2e/support` shows only B14's `settleTransitions` in `media.ts`.
- `geometry.ts` is unchanged.
- The `library-layout` assertions only grew. The drawer's single `expectGeometryPass` became `checkLightAndDark` (the gate plus axe in light and dark). The tests now cover a 3-level tree, the drawer, an open menu, `#/trash`, the New Notebook sheet and the dialogs.

**Pinned sidebar against `01-library.md` §2 (measured by the probes).**
- At 1180: x 20, y 52, width 268, 24 pt bottom gap, radius 20, sticky, glass border and blur. The lockup sits at the top (brand at y 69).
- At 1366: width 288.
- Every value comes from a token except the drawer widths. The drawer's `304px`/`296px` (`Library.module.css:578–590`) were already there before the fix, and no drawer token exists.

**Drawer.** At 820 the drawer's top row clears the window-controls zone: lockup at y 52, `Close sidebar` at x 231, y 52 (the inline end). At 320 the drawer is 280 wide.

**Layout spec, `e2e/library-layout.spec.ts` on all projects.**
- **All 21 tests on the 7 projects pass at `4ed123a`.** I ran them in two queued runs through `ci-slot.sh`:
  - **Run 1** (`b9-library-20261207-223345.log`): the 8 tests that ran all passed. They were webkit-landscape `:24`, `:79` and `:131`, chromium-landscape `:24`, `:79` and `:131`, and webkit-portrait `:24` and `:131`. The tool harness then cancelled the run at 23:11 UTC, with no failure.
  - **Run 2** (`b9-library-20261207-232840.log`): I re-ran the other five projects (webkit-portrait, webkit-pro13, webkit-1024, webkit-split, webkit-slim). 15/15 passed in 2.2 min.
- **Fixer's CI #2:** 21/21 on the same source tree.
- **The gate catches the old code.** On the `cff7465` sidebar, `:24` fails at line 43 on chromium-landscape and at line 61 on webkit-portrait (see the Rulings table).

**Fixer's CI #2** (`~/.local/state/NotEnoughNotes/ci-logs/b9-library-20261207-215702.log`, on `2cb5762`, which has the same source tree as `4ed123a`):

| Stage | Result |
|---|---|
| 1 format | PASS (16.1 s) |
| 2 lint | PASS (87.5 s) |
| 3 typecheck | PASS (23.9 s) |
| 4 tokens | PASS (294/294) |
| 5 coverage | PASS (86 files, 824 tests) |
| 6 build | PASS: `check:dist` 225 files, CSP OK. `check:bundle`: initial JS 182.7/200 KB gz, editor 50.0 KB, precache 4.62 MB (221 files). |
| 7 e2e | **FAIL** (998 s): 262 passed, 6 skipped, 2 failed, both in B1b's `editor-core.spec.ts` on WebKit: `:30` (`[INK-1]` short cancel, webkit-landscape) and `:7` (`strokeCount` 0 within 5 s after reload, webkit-portrait). |
| 8 deps | Not reached. I ran `npm run check:deps`: PASS (597 packages, 105 runtime). |
| 9 audit | Not reached. I ran `npm run audit`: PASS, 0 production vulnerabilities (4 moderate in dev dependencies: glob and minimatch via workbox-build and vite-plugin-pwa). |

Inside the e2e stage:
- `library-layout`: 21/21 on 7 projects.
- `library-core`: 42/42.
- `e2e/u1-*`: 40 passed.
- `editor-lifecycle`: passed.
- `pwa-shell` `@layout`: 21/21, so B14's banners still fit over the new Library header at every width.

**The two `editor-core` failures** are tracked by B1b-fix ruling 11 ("Minor 10").
- **Not caused by B9's fixes:** the fix commits do not touch the engine, persistence or boot.
- **`:7` failed only in B9 runs** (CI #1 and CI #2). It passed in the b14-pwa and b1b-resume CI logs, in the fixer's re-run (8/8), and in my run below (4/4).
- **One link to B9 (unverified):** B9's original build (not the fix) made `compose.ts:149` `await preloadScreen('library')` on every boot. A cold `#/n/<id>` reload therefore loads the Library chunk before the editor mounts. That is extra work on a loaded WebKit run and may be a contributor. If the B1b fix does not settle `:7`, preload only the initial route's screen.

**Coordinator exceptions stay minimal.**
- `git diff cff7465..4ed123a -- src/app/editor` changes one line: `activate`'s `back` branch, from `router.navigate({ kind: 'library' })` to `router.back()`. The sibling-purge `navigate(…, { replace: true })` is untouched.
- `git diff cff7465..4ed123a -- e2e/u1-a11y-and-shell.spec.ts` restores `'#/folder/f-1'` and `'#/search?q=calc'`.
  - It also rewrites B9's comment above the loop: "B9 registers #/trash, so only still-unregistered or legacy path shapes redirect."
  - Against U1's original file, B9's net change is that `'#/trash'` is gone and this comment line is added. Ruling 9 said "No other edit in that file" (Nit 3).
- The eight fix commits touch nothing outside `B9.md`'s allowed paths except these two files. They touch `src/app/library/**`, `e2e/library-{core,layout}.spec.ts` and `docs/notes/B9.md`, and `en.ts` changes only inside `// region B9` (hunks at 680 and 736).

**Merge with B14 (`2cb5762`).**
- `src/test/services.ts` keeps the B9 block and then the B14 region, in `keys.ts` order (B1b, B9, B14).
- `src/app/services/device/device.test.ts` has `FILLED_OWNER_BLOCKS = new Set(['B1b', 'B9', 'B14'])`.

**My targeted runs at `4ed123a`:**

| Check | Result |
|---|---|
| `vitest run src/app/library src/app/services/device/device.test.ts src/ui/strings` | 6 files, 55/55 |
| `check-changed.sh -V` | PASS. Prettier and ESLint (max warnings 0) on every file changed since the merge base, plus incremental `tsc` on the four projects. |
| `npm run build`, `check:dist`, `check:bundle` | PASS: 225 files, CSP OK. Initial JS 182.7/200 KB gz. Editor 50.0 KB. Precache 4.62 MB. |
| `npm run check:deps`, `npm run audit` | PASS (see stages 8 and 9 above) |
| `e2e/library-core.spec.ts`, chromium-landscape | 14/14. Includes Editor Back `:239`, Trash `:375` and SYNC-3 `:436`. |
| `e2e/u1-a11y-and-shell.spec.ts`, chromium-landscape | 13/13. Includes deep links and redirects `:281`. |
| `e2e/editor-core.spec.ts`, webkit-portrait (`nice -n 10`) | 4/4 (15.5 s). `:7` passed. |

**The review's repros, re-run at HEAD:**
- `PROBE_MENU_1180` and `PROBE_MENU_320`: content width is unchanged with a menu open at 320, 820, 1180 and 1366. The menu stays inside the edge bands. The backdrop stops click-through: in probe 4 no `click` reached the content under it.
- `PROBE_NESTED_TREE_AXE`: the layout spec `:24` is axe clean with a 3-level tree.
- `PROBE_TRASH_320`: the layout spec `:79` is axe clean on `#/trash` in light and dark.
- `PROBE_EDITOR_BACK`: core `:239` passes.
- `PROBE_CREATE_SHEET_320`: `:79` passes the R10 gate with the sheet open.
- `PROBE_DEEP_LINKS`: u1 `:281` passes. `#/folder/f-1` and `#/search?q=calc` still redirect to `#/`.

### What I looked at and what I saw

**What I looked at.** Probe screenshots, each in light and dark plus a side-by-side pair, judged against `01-library.md` §2–§4, `visual-direction.png` and 44 × 44 pt targets:
- **1180:** root, nested folder, `…` menu, `+ New` menu, card menu, quarantine popover, New Notebook sheet (with focus ring), Trash.
- **1366:** root and `…` menu.
- **820:** root, drawer, `…` menu.
- **320:** root, drawer, folder with drawer, `…` sheet (scrolled to "Select"), `+ New`, card menu, quarantine sheet, New Notebook sheet (with focus), Trash.
- **Close-ups:** `1180-cardmenu-row1.png` and `1180-quar.png`.
- **Layout-spec shots** from my two runs, in `.shots/B9-recheck/` (root view in light and dark on all 7 projects). I opened webkit-slim (320), webkit-split (507), webkit-portrait (820) and webkit-pro13 (1366).

**What works:**
- **Sidebar.** The pinned sidebar is now the floating Lavender Glass panel of `visual-direction.png` in both themes. The lockup "NotEnoughNotes / Made by Kav1n" sits at its top, clear of the window controls, followed by search, the views and the tree.
- **WebKit layout shots.** They agree with the probes:
  - At 1366 the panel is about 288 pt wide, inset 20 pt, with 52 pt above it and 24 pt below.
  - At 507 and 820 the header lockup starts at x 80, clear of the 72 pt window-controls zone. At 320 it sits below the zone (y ≈ 50).
- **Drawer.** It keeps the lockup, with `Close sidebar` at the inline end.
- **Menus.** From medium width up (820, 1180 and 1366 in the probes) they open as compact anchored popovers with labelled groups. At 320 they open as medium-detent sheets with grabber, title and close, and the body scrolls. Nothing behind them shifts.
- **Choices.** The New Notebook paper and template choices are full 44 pt pills with a clear selected state and focus ring.
- **Trash.** Rows read well, and `Delete now` and `Restore` are 44 pt.
- **Read-only.** The library shows the U1 notice banner.

**What does not:**
- **Detached menus (N1).** A notebook card's menu near the bottom of the window opens 90 pt above its `…` button. Its top edge sits just under the neighbouring folder tile's `…`, and with no header naming the notebook it reads as that folder's menu. The quarantine popover floats 182 pt above its chip, over two other cards.
- **Tree (N2).** The chevrons of a parent row and its child row do not line up: about 17 pt apart at 1180, and about 22 pt in the WebKit shot at 1366. Parent rows are 52 pt tall and leaf rows 44 pt, so the rhythm is uneven.

### New issues (most severe first)

#### N1. [major] Flipped popovers detach from their anchor (card and folder menus, quarantine popover)

- **Where:** U1's `Popover.tsx:73–77`, `computePopoverPosition` ([Popover.tsx:73-77](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/ui/overlays/Popover.tsx#L73-L77)). B9's `Popover`s expose it: menus at `index.tsx:1432`, quarantine at `index.tsx:937`.
- **What:**
  - When the anchor's bottom is within about 208 pt of the bottom safe area (`anchor.bottom + 8 + 200 > vh − bottomSafeMin`), the popover flips above its anchor.
  - It then sets `top = max(minTop, anchor.top − 8 − min(360, vh × 0.5))`, as if every popover were 360 pt tall.
  - Shorter popovers therefore float well above their trigger.
  - `showHeader={false}` leaves item menus without a title naming the item, which makes the detachment misleading.
  - Before the fix these menus were not anchored at all, so this arrives with rulings 2 and 8. It hits every card in the bottom band of the window, a common position.
- **Evidence (probe 2, 1180 × 820, chromium-landscape):**
  - Card "Problem set 3": the trigger top is 567 and the menu spans y 199–477, a 90 pt gap (`1180-cardmenu-row1.png`).
  - Quarantine chip: the top is 563 and the popover spans y 195–381, a 182 pt gap (`1180-quar.png`).
  - U1's editor `MoreMenu` uses its own anchored `ContextMenu`, not `Popover`. Apart from the dev gallery, B9 is `Popover`'s first product consumer.
- **Suggested fix:**
  - **In U1's `Popover`:** when flipping, anchor the bottom edge (`insetBlockEnd: vh − anchor.top + 8`) and cap `maxBlockSize` at the space available. Alternatively, measure the popover before placing it.
  - **Tests:** add a `computePopoverPosition` unit test, and an E2E assertion that the popover's near edge is within 8 ± 2 pt of the trigger for a bottom-row card.
  - **Paths:** both sit outside B9's paths, so they need a coordinator exception or a U1 follow-up.
  - **B9-local mitigation:** a visible header on item menus that names the notebook or folder.

#### N2. [minor] Disclosure chevron hit zone below 44 pt, misaligned chevrons, uneven tree rows (ruling 3 not met)

- **Where:** `Library.module.css` `.navLink span` (538–544) against `.treeDisclosure` (503–513) ([Library.module.css:503-544](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/app/library/Library.module.css#L503-L544)).
- **What:**
  - **Why the box shrinks and grows:** `.navLink span` (specificity 0,1,1) also matches the disclosure `<span>` and beats `.treeDisclosure` (0,1,0). Its `flex: 1 1 auto; min-width: 0; overflow: hidden` lets the chevron's box shrink below 44 pt next to a long name and grow next to a short one.
  - **Uneven rows:** parent rows are 52 pt (the 44 pt disclosure plus the 4 pt `.navLink` block padding on each side), while leaf rows are 44 pt.
  - **Why the gate misses it:** the R10 gate cannot see the problem, because the disclosure is an `aria-hidden` `<span>` and not one of its interactive selectors.
- **Evidence (probe 2 at 1180, `elementFromPoint` sweep):**
  - The disclosure is 18 pt wide on a long-named root row and 59 pt on "Calculus II".
  - A tap 30 pt in from the inline end of the expanded long-named row navigated to `#/?folder=<root>` instead of collapsing it.
  - In the screenshots the parent and child chevrons are about 17 pt apart horizontally.
  - The fixer's note (`B9.md:109`) claims a 44 × 44 zone.
- **Suggested fix:**
  - Scope the label rule (`.navLink > span:not(.treeDisclosure)`), or pin the disclosure (`.navLink .treeDisclosure { flex: 0 0 var(--size-touch-min); min-inline-size: var(--size-touch-min); }`).
  - Keep rows at 44 pt, either with a negative `margin-block` on the disclosure or with no block padding on parent rows.
  - Add an E2E assertion that the disclosure box of a long-named folder is ≥ 44 × 44 and that tapping its centre toggles without navigating.

#### N3. [minor] The ruling 8 tests do not prove the fix

- **Where:** `Library.test.tsx:432` and `library-core.spec.ts:436`.
- **What:** both tests assert the dialog's name, the body, Retry calling `retry(id)`, and close. The old modal `Sheet` satisfies all of that, and nothing checks for a non-modal popover anchored to the chip. "Done means" requires a test for ruling 8 that fails on the old code.
- **Evidence:** I restored `index.tsx` from `cff7465`. Unit `:432` passed, and E2E `:436` passed (2.7 s, chromium-landscape).
- **Suggested fix:**
  - At ≥ medium, assert `aria-modal="false"`, no `data-sheet-detent`, and (in E2E) the popover's near edge within 8 ± 2 pt of the chip. This also covers N1 once it is fixed.
  - At compact, assert `data-sheet-detent="medium"`.
  - In the unit test, assert the inline position against a stubbed `getBoundingClientRect`.

#### N4. [minor] An outside tap drops focus to `<body>` instead of returning it to the invoking control (ruling 2, one clause)

- **Where:** U1's `Popover.tsx:139` (backdrop `onMouseDown={onClose}`) and `Sheet.tsx:76` (scrim `onMouseDown`) ([Popover.tsx:139](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/ui/overlays/Popover.tsx#L139), [Sheet.tsx:76](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9-library/src/ui/overlays/Sheet.tsx#L76)). B9's menus and quarantine popover use both.
- **What:**
  - On close, the overlay stack returns focus to the trigger.
  - The browser then runs the default action of the same `mousedown` and blurs it, because the backdrop that was tapped is gone.
  - Keyboard users who dismiss with a pointer, and switch users, lose their place (WCAG 2.4.3).
  - Ruling 2 asks for focus to return after an outside tap as well as after `Escape`. The fixer's note (`B9.md:108`) says it does.
- **Evidence (probe 4, chromium-landscape):**
  - **1180, `Popover` with `aria-modal="false"`:** the focus log is `mousedown div` → `focusout "Last edited"` → `focusin "Library options"` → `focusout "Library options" → null`. `document.activeElement` ends on `body`.
  - **320, `Sheet` with `data-sheet-detent="medium"`:** the same sequence, ending on `body`.
  - **Probe 3:** the same result for a touch tap and for a card's Options menu. `Escape` correctly returns focus to the trigger.
- **Suggested fix:**
  - **In U1:** call `event.preventDefault()` in both backdrop `mousedown` handlers, and add a unit test. This is outside B9's paths, so it needs an exception or a U1 follow-up.
  - **B9-local alternative:** refocus the stored trigger after an outside close.

#### Nits

1. **`Library.module.css:10`, `.shell button { transition-property: transform; }` (`02e35e3`).** It removes U1's colour transitions from every Library button so that buttons flip theme in step with the shell. Hover and press colours are now instant in the Library and animated everywhere else. Suppress transitions only while the theme switches, for example with a short-lived attribute.
2. **`en.ts:733` and `en.ts:735`.** `library.expandFolder` and `library.collapseFolder` are unused now that the chevron `IconButton` is gone. Remove them.
3. **`e2e/u1-a11y-and-shell.spec.ts:288`.** The rewritten comment line is an edit beyond ruling 9's "No other edit in that file". It is harmless and accurate, so the coordinator may accept it.
4. **`docs/notes/B9.md`.**
   - Line 108 says an outside tap restores focus (it does not, N4), and line 109 claims a 44 × 44 chevron zone (N2).
   - Some lines are stale:
     - line 130 lists the post-merge Back check as open (core `:239` now covers it);
     - lines 143–144 still describe the dropped u1 hashes, which contradicts ruling 9;
     - line 147 still gives the wind-down state as `895761c` with "final CI verdict pending".
   - The `.shots/B9/` files listed from line 92 predate `31d8e9e` and `02e35e3`.

**Checked and fine:**
- The `problems.ts` e2e hook (`293bfb9`) sits behind `import.meta.env.MODE === 'e2e'`, so production builds drop it, and `check:dist` passes.
- The `…` menu's groups match ruling 2's Sort, View, and Select and actions.

### Seen but not counted (present before the fixes)

- **320 header.** `…` and `New` wrap onto a second row, and a long folder title takes three lines. `01-library.md` §2 asks for one row with a truncating title.
- **Drawer shape.** The drawer is edge-attached with radius 0 and 296 pt wide: `max-inline-size: min(296px, …)` clamps the `304px`. The spec's drawer is a floating 304 pt panel.
- **"Select" icon.** "Select" uses the `check` icon (`index.tsx:563`, `:1206`), while `01-library.md` §2 names `check-check`. Next to "Last edited" it reads like a checked state.
- **Search placeholder.** "Search notebooks, handwriting, PDFs…" is cut mid-glyph with no ellipsis.
  - **Where:** in the 268 pt sidebar at 1180 and 1366, and in the main search field at 320 (`webkit-slim` shot).
  - **Why it is not counted:** the string (`en.ts:22`) and `SearchField` are shared U1 code, and the sidebar was 268 pt wide before the fixes too.
  - **Fix:** a shorter placeholder in narrow fields, or `text-overflow: ellipsis`.
- **Missing Help item.** The `…` menu has no "Help → Gestures & shortcuts" item (`01-library.md` line 58; which task owns it is **unverified**).

### Unverified

- **Real iPad hardware:** iPadOS Safari and the standalone PWA, the real window-control overlay geometry, `backdrop-filter` on the glass sidebar, Pencil, and VoiceOver touch. One VoiceOver question: how a VoiceOver user dismisses a header-less menu popover without a hardware keyboard.
- **Focus return on iPad:** iPadOS Safari does not focus a button on tap, so the overlay stack may record `<body>` as the return target. `Escape` focus return on a real iPad is **unverified**; Chromium focuses on click.
- **`editor-core.spec.ts:7`:** whether `preloadScreen('library')` contributes to the WebKit failure under load.
- **Drawer width:** whether 296 or 304 pt is intended.
