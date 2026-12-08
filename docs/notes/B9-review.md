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

## Re-check 2 (2026-12-08)

RE-CHECK 2: FIX NEEDED

- **Commit checked:** `66a293d` on `Kav-1n/b9-library`.
  - The branch was fast-forwarded to the integration head `c081f38`, which holds B9, B9i and OB3b.
  - The fixer then committed `eff14ba` (rulings 1, 2, 4, 5, 6), `5a3bd8c` (unit tests) and `e2e199a` (E2E tests).
  - Next came the integration merge `89f13f5` (`d6c083e`), then `030a195` (shots), `d996dd0` (note) and `66a293d` (ruling 9 axe wait, note).
- **Re-checker:** claude-opus-5-5 (Orca worker). The fixer was gemini-4-neon.
- **Scope:** the 8 rulings in `docs/task-specs/reviews/B9-fix2.md` and the coordinator's ruling 9 (`e2e/support/axe.ts`). I checked nothing else.
- **Method:**
  - I read the rulings, the fixer's section "Review fixes 2 (2026-12-08)" in `docs/notes/B9.md` and every hunk of the fixer's six commits.
  - **Mutation probes.** I used a scratch worktree at `66a293d` in `/tmp`, now removed. For each fix I restored the old code (`b03dc07`, or `cff7465` for ruling 3), ran only that ruling's tests, then restored HEAD and rebuilt `dist-e2e`.
  - **Measurement probe.** A temporary spec in the scratch worktree, never committed, measured geometry, outside taps (mouse and real `touchscreen.tap`), popover height caps and screenshots.
  - **B3 cross-check.** A second scratch worktree at `b3-tools` head `1777b20`, also removed.
  - **Ruling 9 probe.** A third scratch worktree at `66a293d`, also removed, counted running transitions after a theme switch on WebKit.
  - **Runs.** Targeted runs ran in the shared worktree with `E2E_PORT=5879` and 2 workers. WebKit runs used `nice -n 10`. I ran no full CI; I read the fixer's log.

### Verdict

**Rulings 2 to 7 and 9 are met. Each test for rulings 1 to 4 fails on the old code and passes at HEAD.**

- **Ruling 1 is met as written, but its implementation drops U1's 60vh popover cap (N5, major).**
  - Flipped popovers now sit 7.7 pt above their triggers, which was the goal.
  - The new inline `maxBlockSize` replaces the design cap with "all the free space". That is up to 88 % of the window height at 1180 × 820.
  - Nothing in B9 shows it today, because B9's menus keep their own 60vh cap.
  - B3's tool-options popovers grow from 492 to 690–720 pt on the combined code. No test in either branch catches this, so the combined full CI that the coordinator relies on will pass.
- **Ruling 8 is not met in one clause: the screenshots (N6, minor).**
  - `.shots/B9/` holds 4 files, all at 1180, and only one of them is dark.
  - The ruling asked for light and dark, at 1180 and 320, of the tree, an open menu and the quarantine popover.
  - My 12 shots in `.shots/B9-recheck2/` cover that set at HEAD, and I inspected them.

**New issues:** 0 blocker, 1 major (N5), 1 minor (N6), 4 nits (N7 to N10).

**What the user sees at HEAD:**
- Flipped menus and the quarantine popover hug their trigger.
- Tree rows are an even 44 pt, with one chevron column at the inline end.
- An outside tap closes a menu or sheet without activating what lies under it, and focus goes back to the trigger.
- Compact sheets are unchanged.

I found no regression in B9's own screens.

### Rulings

Mutation probes ran on chromium-landscape unless another project is named. "Old" means the file restored from the commit named.

| Ruling | Fix evidence (file, lines) | Test | Mutation probe (old code → HEAD) | Result |
|---|---|---|---|---|
| 1 major: flipped popovers (U1 exception) | **`Popover.tsx` `computePopoverPosition`:** the flip test at `:76` is unchanged. **Flipped** (`:83–90`): `insetBlockEnd = max(24, vh − anchor.top + 8)` and `maxBlockSize = max(0, vh − insetBlockEnd − minTop)`. **Below** (`:93–98`): `top = max(minTop, anchor.bottom + 8)` and `maxBlockSize = max(0, vh − 24 − top)`. **Unchanged:** the no-anchor branch, the handedness clamp and the compact `Sheet`. **CSS:** `Overlays.module.css:112` changes `max-height` to `max-block-size`, with the same value. | `overlays.test.tsx:110`: below (`152px`, `644px`), above (`208px`, `564px`), and a short window (vh 300: `98px`, `154px`). `library-core.spec.ts:520`: the bottom-row card menu and the quarantine popover, with signed gaps of 6–10 pt at 1180 × 820. | Old `Popover.tsx` and `Overlays.module.css` (`b03dc07`): unit **FAIL** at `:116` (`maxBlockSize` undefined, expected `'644px'`). E2E `:520` **FAIL** at line 588 (gap 89.73 > 10). PASS at HEAD. | **MET as written**, with regression **N5**: the 60vh cap is lost. Nit **N7**. |
| 2 minor: tree disclosure | **`Library.module.css`:** the label rule is now `.navLink > span:not(.treeDisclosure)` (`:504`). `.treeItem` (`:512`) has no block padding and no inline-end padding. `.treeDisclosure` (`:525–529`) is `flex: 0 0`, with inline and block size `var(--size-touch-min)`. | `library-core.spec.ts:618`, for a 40+ character folder at 1180 and in the 320 drawer: every row 43–45 pt, disclosure ≥ 43.5 × 43.5, a centre tap toggles `aria-expanded` both ways, and the hash is unchanged. | Old `Library.module.css` (`b03dc07`): **FAIL** at line 649 (row 52 > 45). Only the selector reverted to `.navLink span`: **FAIL** at line 658 (disclosure width 13.11). PASS at HEAD. | **MET.** The probe found all 7 rows 44 pt at both widths. Chevrons sit in one column (x 227 at 1180, x 215 in the drawer), each level is indented 16 pt, and the 40-character name ends in an ellipsis. Nit **N8.3**. |
| 3 minor: ruling 8 tests | No source change (ruling 8's code was already right). | `Library.test.tsx:438`: `aria-modal="false"`, no `data-sheet-detent`, inline position against a stubbed rect (`170px` and `252px`, `:470–473`), and a `medium` detent at compact (`:490`). `library-core.spec.ts:437`: the same attributes, a near gap of 6–10 pt at 1180 × 820 (`:492–501`), and a `medium` detent at 320 × 800 (`:512`). | Quarantine `<Sheet>` from `cff7465` restored in `index.tsx`: unit **FAIL** at `:470` (`aria-modal` `'true'`). E2E `:437` **FAIL** at line 492 (`aria-modal` `"true"`, detent `"large"`). PASS at HEAD. | **MET.** Nit **N8.1**. |
| 4 minor: outside-tap focus (U1 exception) | **`Popover.tsx:154–157`:** the backdrop `onMouseDown` calls `ev.preventDefault(); onClose();`. **`Sheet.tsx:76–80`:** `ev.preventDefault()` added inside the existing `ev.target === ev.currentTarget` check. That is the only line changed in `Sheet.tsx`. | `overlays.test.tsx:133`: after a backdrop or scrim `mousedown`, `defaultPrevented` is true and focus is on the trigger. `library-core.spec.ts:683`: an outside tap at 1180 and at 320 leaves the trigger focused. | Both `preventDefault`s removed: unit **FAIL** at `:187` (popover `defaultPrevented` false). E2E `:683` **FAIL** at line 705 (`toBeFocused`, element "inactive"). Only the `Sheet` one removed: unit **FAIL** at `:204`. PASS at HEAD. | **MET.** **Touch:** real taps return focus to `Library options` in both runs below, whether or not the trigger had focus first, and nothing under the tap is activated. **Runs:** webkit-portrait `touchscreen.tap` on the popover backdrop; webkit-slim `touchscreen.tap` on the medium `Sheet`'s scrim. Nit **N8.2**. |
| 5 nit: colour transitions | `.shell button { transition-property: transform; }` is gone from `Library.module.css`. The theme-switch lag is described for B13 in `B9.md:152` and `:158`. | `shell.spec.ts` (see Ruling 9) | n/a | **MET.** |
| 6 nit: unused strings | `library.expandFolder` and `library.collapseFolder` are removed from `en.ts`. `grep` finds no use in `src` or `e2e`. | `strings.test.ts` (CI stage 5) | n/a | **MET.** |
| 7 nit: U1 comment | The `u1-a11y-and-shell.spec.ts:288` comment stays. Since `b03dc07` the file changed only in the integration commits `d2f69d5` and `ea0c4d4`. | `u1-a11y-and-shell.spec.ts`: 13/13 | n/a | **MET.** |
| 8 nit: note and shots | The stale lines are fixed. "Review fixes 2 (2026-12-08)" (`B9.md:123–136`) maps every ruling to commits and tests. | n/a | n/a | **NOT MET** in the shots clause (N6). Note nits: **N9**. |
| 9 coordinator: steady-state axe | `e2e/support/axe.ts:25–45`: waits up to 2 s until no `CSSTransition` is running, swallows a timeout, then runs `analyze()` and the unchanged `toEqual([])` assertion. | `shell.spec.ts` on webkit-landscape | n/a | **MET** (see Ruling 9). |

The fixer's mutation claims in `B9.md:140–144` match my runs. The claim at `B9.md:145` does not (N9).

### Scope

The fixer's commits touch only these files:
- `src/app/library/Library.module.css` and `Library.test.tsx`;
- `src/ui/overlays/Popover.tsx`, `Overlays.module.css` (1 line), `Sheet.tsx` (1 line) and `overlays.test.tsx`;
- `src/ui/strings/en.ts` (4 lines removed);
- `e2e/library-core.spec.ts`, `e2e/library-layout.spec.ts` (1 shot line) and `e2e/support/axe.ts` (ruling 9);
- `docs/notes/B9.md`.

No other `src/ui/**` file changed. The `src/app/library/extensions.ts`, `seam.ts` and `index.tsx` hunks in `b03dc07..66a293d` come from the B9i merge `37f14da`, not from the fixer.

### Commands and results

All runs are in the shared worktree at `66a293d`, after `. scripts/env.sh`. `E2E_PORT=5879 E2E_WORKERS=2` throughout.

| Command | Result |
|---|---|
| `timeout 600 npm run typecheck` | PASS, all 4 projects (18 s) |
| `timeout 600 npx eslint src/ui/overlays src/app/library e2e/support/axe.ts e2e/library-core.spec.ts e2e/library-layout.spec.ts e2e/u1-a11y-and-shell.spec.ts` | PASS, 0 problems (16 s) |
| `timeout 900 npx vitest run src/ui/overlays src/app/library --maxWorkers=2` | PASS: 5 files, 55 tests (overlays 11, Library 22, trash 11, projection 7, extensions 4) |
| `timeout 900 npm run build:e2e` | PASS (4 s) |
| `npx playwright test e2e/library-core.spec.ts --project=chromium-landscape` | **17 passed** (15.9 s) |
| `npx playwright test e2e/library-layout.spec.ts --project=chromium-landscape` | **3 passed** (14.1 s) |
| `npx playwright test e2e/u1-a11y-and-shell.spec.ts --project=chromium-landscape` | **13 passed** (42.5 s) |
| `nice -n 10 npx playwright test e2e/library-core.spec.ts --project=webkit-portrait -g "outside tap"` | **1 passed** (7.4 s) |
| `nice -n 10 npx playwright test e2e/shell.spec.ts --project=webkit-landscape` (ruling 9) | **5 passed, 1 skipped** (14.4 s). `:29` passed (7.6 s) and `:209` passed (4.9 s). `:168` skips on WebKit by its own `test.skip`. |

**The fixer's full CI.** Commit `030a195`, log `b9-library-20261208-003049.log`, 1258 s.
- Stages 1–6 PASS, including 844 unit tests (708 node, 136 jsdom).
- Stage 7: 270 passed, 6 skipped, 3 failed. The failures are WebKit `shell.spec.ts:29` and `:209` on webkit-landscape and `:209` on webkit-1024: axe colour contrast sampled mid theme transition. That is B13's work, not a finding.
- Stages 8–9 are not in the log; the fixer reports them passing when run directly (`B9.md:150`).
- `d996dd0` and `66a293d` change only `docs/notes/B9.md` and `e2e/support/axe.ts`.

### Probe measurements

All at HEAD on chromium-landscape unless another project is named.

- **Tree, 3 levels, 7 folders, one 40-character name.**
  - **1180 (pinned):** all rows 44 pt; every disclosure 44 × 44 at x 227; icons at x 49, 65 and 81 (16 pt per level); the long name ends in an ellipsis.
  - **320 (drawer):** rows 44 pt; disclosures at x 215; icons at x 32, 48 and 64.
- **Outside tap over the centre of a notebook card (`Gamma`) while `Library options` is open.**
  - **Chromium (mouse) and webkit-portrait (real `touchscreen.tap`):** the hash is unchanged (no click-through), the menu closes, and focus returns to `Library options` whether or not the trigger was focused first.
  - **webkit-slim (320 × 800):** the menu is a medium `Sheet` (y 416, 360 tall). A `touchscreen.tap` on its scrim at (160, 208) gives the same result.
  - **webkit-split (507 × 1180):** the menu is a popover. One `touchscreen.tap` on its backdrop, with the trigger focused first, gives the same result.
- **Flipped placement.**
  - `Options for Card 08`: menu bottom 559, trigger top 566.7, a 7.7 pt gap.
  - Quarantine popover: bottom 555, chip top 562.7, a 7.7 pt gap. Same in dark.
- **Tall content opening below a mid-screen chip (y 375.5, popover top 428).**
  - **HEAD:** 368 pt tall (= 820 − 24 − 428), scrolling inside.
  - **Old `b03dc07` position code:** 492 pt tall, with its bottom at 920, so it ran 100 pt off the 820 pt window. Ruling 1 fixes that.
- **Tall content near the top (N5).** The `Library options` popover (trigger y 20–64, popover top 72) with 40 extra lines appended:
  - **HEAD:** 724 pt tall (inline `maxBlockSize: 724px`).
  - **Old code:** 492 pt (60vh). Its natural height without the extra lines is 462.78 pt.

### Screenshots

These are in `.shots/B9-recheck2/` (gitignored, uncommitted). I took them at HEAD on chromium-landscape at 1180 × 820 and 320 × 800, and inspected every one.

- `chromium-landscape-tree-1180-light.png`, `-tree-1180-dark.png`, `-tree-320-light.png`, `-tree-320-dark.png`
  - Even 44 pt rows, chevrons in one column at the inline end at every level, 16 pt indent steps, and ellipsis truncation. Contrast is clean in both themes.
- `chromium-landscape-menu-1180-light.png`, `-menu-1180-dark.png`
  - `Options for Card 08` is flipped and sits 7.7 pt above its trigger.
  - In the dark run Card 08 is the first card, so the menu opens toward the pinned sidebar (handedness rule). The glass shows the sidebar text faintly through it; that is U1 glass and unchanged.
- `chromium-landscape-menu-320-light.png`, `-menu-320-dark.png`
  - A medium-detent `Sheet`. The last item, `Move to Trash`, is cut at the detent edge, which signals that the sheet scrolls.
- `chromium-landscape-quarantine-1180-light.png`, `-quarantine-1180-dark.png`
  - A flipped popover 7.7 pt above the chip. Title, body and `Retry now` are readable in both themes.
- `chromium-landscape-quarantine-320-light.png`, `-quarantine-320-dark.png`
  - A medium `Sheet` (y 502) with its whole content and `Retry now` visible.
- `b3-pen-options-default-b3-baseline.png`, `b3-pen-options-default-with-b9-popover.png`, `b3-pen-options-fountain-b3-baseline.png`, `b3-pen-options-fountain-with-b9-popover.png`
  - B3's Pen options before and after B9's overlay files (see the B3 section).

### B3 toolbar popovers against the ruling-1 change

The coordinator's decision in `B9-fix2.md` is: "whichever of B3 and this fix merges second runs its full CI on the combined code, which covers them". I tested that.

- **Setup.**
  - B3 head is `1777b20`, and its merge base with B9 is `d6c083e`.
  - B3 does not touch `src/ui/overlays` against `b03dc07`, and the lockfiles are identical. So "combined" means B3 plus B9's `Popover.tsx`, `Overlays.module.css` and `Sheet.tsx` at `66a293d`. I ran it in a scratch worktree, now removed.
- **Pen options at 1180 × 820.** The Pen button is at y 24–68 and the popover top at 76.

  | Build | Default pen | Fountain pen | Cap in force |
  |---|---|---|---|
  | B3 alone | 492 pt (content 688) | 492 pt (content 744) | CSS 60vh |
  | B3 + B9 overlays | **690 pt** | **720 pt** | inline `720px` (= 820 − 24 − 76), 84–88 % of the window |

  In the fountain pair, B3 alone stops at y ≈ 568. With B9's code the popover runs to y ≈ 796 and covers the left half of the page from the toolbar to the bottom.
- **Tests on the combined code:** `e2e/b3-toolbar.spec.ts` 5/5 and `e2e/b3-tools.spec.ts` 4/4 pass (single-spec runs, chromium-landscape). **The combined full CI would therefore pass and not show the regression.**
- **Not affected by ruling 1:**
  - B3's tool popovers open below the top toolbar, so the flip branch and its gap do not apply. The 8 pt gap, the handedness side and the compact `Sheet` are unchanged.
  - The ruling-4 `preventDefault` acts only on the backdrop's `mousedown`. A dismissing tap still lands on the backdrop, not the canvas.
- **Verdict:** ruling 1 regresses B3's popover height (N5). The fix belongs in `computePopoverPosition` before either branch merges second.

### Ruling 9 assessment

**The wait cannot hide a real violation.**
- `expectNoAxeViolations` (`e2e/support/axe.ts:25–45`) waits at most 2 s, and on timeout `.catch` swallows only the wait.
- `analyze()` and `expect(formatted).toEqual([])` then run exactly as before, so a steady-state contrast failure still fails. The wait only moves the sample point from mid-transition to after it.

**It waits for the right thing.**
- It counts only `CSSTransition`s with `playState === 'running'`, so infinite CSS animations (for example U1's `nenSpin` spinner) cannot stall every axe call for 2 s.
- A transition started by a theme change just before the call is seen: the probe below counts 15 running right after `setColorScheme`.
- Playwright's WebKit has `CSSTransition` (`typeof` is `"function"` in my probe), so the wait is active where the failures were.

**Other points.**
- **Cost:** at most 2 s per axe call; in practice, the remaining transition time.
- **Placement:** it lives in B1's `e2e/support`, under the coordinator's ruling 9 exception.
- **Run:** `shell.spec.ts` on webkit-landscape passes 5 of 5, with 1 skipped. That includes `:29` and `:209`, the two tests that failed on this project in the fixer's CI.
- **Mechanism probe** (scratch worktree at `66a293d`, webkit-landscape, `nice -n 10`):
  - Right after `setColorScheme(page, 'dark')`, 15 `CSSTransition`s are running, for example border colours and the `color` of the `New folder` button.
  - The same predicate returns true after 458 ms (dark) and 390 ms (light), well inside the 2 s cap.
  - So the wait sees exactly the theme transitions that axe used to sample, and the pass is not just a quieter machine.
- **Nit:** the predicate duplicates B14's `settleTransitions` (N10).

### New issues (most severe first)

#### N5. [major] Ruling 1's inline `maxBlockSize` removes U1's 60vh popover cap

- **Where:** `src/ui/overlays/Popover.tsx:85` and `:89` (flipped), and `:94` and `:98` (below). `vh` is `window.innerHeight` (`:146`).
- **What is wrong:**
  - `computePopoverPosition` returns `maxBlockSize` as an inline style.
  - Inline style beats the `.popover` rule `max-block-size: min(60vh, calc(var(--vv-height, 100dvh) - 96px))` (`Overlays.module.css:112`). So the effective cap is now only the free space: up to 724 of 820 pt in landscape, and up to 1084 of 1180 pt in portrait.
  - The design caps every anchored popover at 60vh "so the page remains visible". See `docs/design/components.md:85`, `docs/design/screens/03-tool-options.md:11` and `:94` ("so half the page is never hidden (R13)"), `docs/design/ia.md:99–102` and `docs/design/screens/08-sync-storage.md:48`.
  - The new cap also ignores `--vv-height`, which `src/app/layout/viewport.ts:39` sets from `visualViewport` and which the CSS cap used to keep popovers above the on-screen keyboard. The real-iPad effect is unverified.
- **Evidence:**
  - **B9 probe:** the near-top `Library options` popover with tall content is 724 pt at HEAD and 492 pt on the old position code.
  - **B3:** Pen options on the combined code is 690/720 pt against 492/492 on B3 alone (screenshots above).
  - **No test catches it:** `overlays.test.tsx:116` and `:123` assert the uncapped values (`644px`, `564px`), and B3's specs pass on the combined code.
- **Effect on B9 alone:** none visible today.
  - B9's popovers are menus, and the inner `.menu` keeps its own `max-height: min(60vh, …)` (`Overlays.module.css:145`).
  - The `Library options` menu is 462.78 pt tall, under the cap, and the quarantine popover is short.
  - The first popover with tall content, B3's tool options, shows it.
- **Cause:** the ruling asked for space caps and did not mention the 60vh rule, and the fixer implemented it literally. It needs a coordinator ruling.
- **Suggested fix:** keep both caps.
  - **Option A:** return ``maxBlockSize: `min(60vh, calc(var(--vv-height, 100dvh) - 96px), ${String(Math.round(space))}px)` ``. CSS `min()` is valid in an inline style.
  - **Option B:** set `--popover-space: ${space}px` inline, and make the rule `max-block-size: min(60vh, calc(var(--vv-height, 100dvh) - 96px), var(--popover-space, 100vh))`.
  - The flipped popover keeps its bottom edge pinned, so its 8 pt gap holds when 60vh is the smaller cap.
  - Update `overlays.test.tsx:110`, and add one check that a near-top popover with tall content stays ≤ 60vh. The E2E form of my probe works: append content to the open `Library options` popover and compare its height with `0.6 × innerHeight`.

#### N6. [minor] Ruling 8's screenshots are incomplete

- **Where:** `.shots/B9/` (uncommitted) and `docs/notes/B9.md:92–97`.
- **What is wrong:** the ruling asks for shots "light and dark, 1180 and 320, the tree, an open menu and the quarantine popover".
  - `.shots/B9/` holds 4 files from 00:28–00:29, all chromium-landscape 1180 × 820: `library-light`, `library-dark`, `library-menu-light` and `library-quarantine-1180-light`.
  - **Missing:** all six 320 views (drawer tree, menu `Sheet`, quarantine `Sheet`, each in light and dark), and the dark menu and dark quarantine popover at 1180.
- **Evidence:** `ls .shots/B9/`. `030a195` adds only two `shot()` calls, both light: `library-core.spec.ts:602` and `library-layout.spec.ts:74`.
- **Suggested fix:** either retake and list the missing 8 views, or accept the 12 inspected shots in `.shots/B9-recheck2/` as the record. Nothing user-visible is unknown.

#### N7. [nit] The flip rule can choose the smaller side in short windows

- **Where:** `Popover.tsx:76`, `flipAbove = anchor.bottom + 8 + 200 > vh − 24`. This line is unchanged, but it now feeds the new caps.
- **What is wrong:** below about 532 pt of window height, a popover can flip above into less room than it would have below.
  - Example: vh 300 and a 44 pt anchor at top 60 give `insetBlockEnd` 248 and `maxBlockSize` **4 pt**. Opening below would give 164 pt.
  - At vh ≥ 532 the side above always has at least as much room whenever the rule flips.
  - The fixer's short-window case (`overlays.test.tsx:126`, anchor top 210) has more room above, so it does not cover this.
- **Reach:** no Playwright project is under 768 pt tall. Whether Stage Manager or the keyboard can produce such heights is unverified.
- **Suggested fix:** flip only when there is more room above (`anchor.top − 8 − minTop > vh − 24 − anchor.bottom − 8`). Add the vh 300 / top 60 case to `overlays.test.tsx:110`.

#### N8. [nit] Three tests are weaker than their fixes

The fixes hold; these tests would let a later regression through.

1. **`library-core.spec.ts:497–499` (ruling 3).**
   - **Problem:** it uses `Math.abs` gaps, so a popover that overlaps the chip by 6–10 pt passes.
   - **Fix:** use a signed gap, as `:586` and `:606` do. This chip opens below, so `popBox.y − chipBottom` should be in [6, 10].
2. **`library-core.spec.ts:696–703` (ruling 4).**
   - **Problem:** it calls `moreBtn.focus()` and then `page.mouse.click`. Its webkit-portrait run, the ruling's "touch path", therefore sends mouse events only, and the trigger was focused before opening.
   - **Probe:** my `touchscreen.tap` probes pass without the `focus()` call.
   - **Fix:** when the project has touch, tap with `page.touchscreen.tap` and skip `focus()`.
3. **`library-core.spec.ts:618` (ruling 2).**
   - **Problem:** nothing asserts that the chevrons line up, although the ruling says "the indent step is the only horizontal offset between levels". The probe shows they do line up.
   - **Fix:** assert one disclosure x for all rows and an icon x of `iconX(level 1) + 16 × (level − 1)`, with a third level in the fixture.

#### N9. [nit] Inaccuracies in `docs/notes/B9.md`

- **`:100`:** "three items (N1, N2, N3, N4)" lists four.
- **`:136`:** the ruling 9 row's commit reads "ruling 9 commit"; it should say `66a293d`.
- **`:145`:** it says the ruling 3 tests fail "against `b03dc07` on the flipped quarantine popover distance check". They do not.
  - The chip in `:437` and `Library.test.tsx:438` opens below, and both pass on the `b03dc07` position code (my ruling-1 mutation).
  - The flipped-distance failure is `:520`, a ruling-1 test. The ruling-3 proof is the `cff7465` `Sheet` failure, which the same bullet also states.
- **`:92–97`:** lists only the 4 shots (N6).

#### N10. [nit] Ruling 9's wait duplicates `settleTransitions`

- **Where:** `e2e/support/axe.ts:25–45` and `e2e/support/media.ts:19–36`.
- **What is wrong:** B14's `settleTransitions(page, timeoutMs = 3_000)` already waits for "no running `CSSTransition`", and its doc comment says to call it before axe.
  - The new block repeats that predicate. It uses `instanceof CSSTransition` with a feature check where `settleTransitions` uses `constructor.name`, and it adds `.catch`.
  - Two copies can drift.
- **Suggested fix:** in `expectNoAxeViolations`, call `await settleTransitions(page, 2_000).catch(() => undefined)`. If the feature check matters, move it into `settleTransitions`. There is no behaviour change.

### Checked and fine

- **Rulings 2, 3 and 4:** every test fails on the old code and passes at HEAD. Ruling 4's unit test checks the popover and the `Sheet` separately (removing only the `Sheet` fix fails at `:204`).
- **Ruling 1 placement:** flipped card menu and quarantine popover sit 7.7 pt from their triggers in light and dark. Mid-screen "below" popovers no longer run off the window.
- **No-anchor placement, handedness and the compact `Sheet`** are untouched, by diff, measurement and screenshots.
- **No click-through:** an outside tap over a card (chromium mouse, WebKit touch) or on the compact scrim (WebKit touch) leaves the hash unchanged.
- **Focus** returns to the trigger after an outside tap at 1180, 820, 507 and 320.
- **Compact sheets at 320:** the menu and quarantine `Sheet`s are medium-detent, and `Retry now` is visible.
- **Tree geometry, light and dark contrast** in the 12 B9 shots.
- **Rulings 5–7:** confirmed by grep and history. Ruling 5's theme lag is described for B13.
- **Note:** the "Review fixes 2" table maps every ruling to commits and tests (N9 aside).

### Seen but not counted

These were present before the fixes or are outside the rulings.

- **1180 sidebar:** with 7 folders, the bottom `Settings` row is cut at the panel's bottom edge until the sidebar scrolls. The sidebar is a scroll container, and the 44 pt rows reduce the overflow that the 52 pt rows had at `b03dc07`.
- **320 card menu `Sheet`:** the title wraps to two lines ("Options for Card / 08"). That is U1 `Sheet` behaviour.

### Unverified

- **No iPad here.** Unverified on a real device:
  - focus return and click-through on iPadOS Safari;
  - whether `window.innerHeight` shrinks with the on-screen keyboard (N5's `--vv-height` point and N7);
  - the smallest Stage Manager window height (N7).
- **B3 numbers** use B3 at `1777b20`. Later B3 commits may change content heights, but not the cap.

## Re-check 3 (2026-12-08)

RE-CHECK 3: PASS

- **Commit checked:** `673787e` on `Kav-1n/b9-library`.
  - After re-check 2 (`c39608b`), the fixer merged integration (`2a53726`: docs, `.gitignore` and `scripts/ci-slot.sh`). Then came `6d726dd` (rulings 1, 3, 4 and 6) and `6f8503d` (rulings 2 and 5, note only).
  - Next came the integration merge `1823fa5` (`9d186bd`: the Vitest node isolation change in `vitest.config.ts`, plus docs), which ticket 66 tested, and `673787e` (note only).
- **Re-checker:** claude-opus-5-5 (Orca worker). The fixer was gemini-4-neon.
- **Scope:** the 6 rulings in `docs/task-specs/reviews/B9-fix3.md` and the coordinator's B3 cross-check decision in the same file. I checked nothing else.
- **Method:**
  - I read the rulings, the fixer's section "Review fixes 3 (2026-12-08)" in `docs/notes/B9.md` and every hunk of `6d726dd`.
  - **Mutation probes.** I used a scratch worktree at `673787e` in `/tmp`, now removed. For each ruling I put back the old code (`66a293d`) or applied a mutation that models the regression the test guards. Then I rebuilt `dist-e2e`, ran only that ruling's tests and restored HEAD. For ruling 4 I also ran the old `66a293d` spec against each mutation, to show what the stronger tests add.
  - **Measurement probe.** A temporary spec in the scratch worktree, never committed, measured popover heights, gaps and caps and the theme-switch transitions, and took the screenshots.
  - **B3 cross-check.** A second scratch worktree at B3's `819b8bc`, also removed.
  - **Runs.** `B9-fix3.md` asks the re-checker to run in a scratch worktree so that `b9-library` stays untouched while the ticket waits. Ticket 66 had ended before I started, and the dispatch named `b9-library`, so the HEAD runs below ran there. They changed no tracked file (`git status` stayed empty), and `dist-e2e` is the HEAD build. All mutations ran only in the scratch worktree.
  - `E2E_PORT=5879` and 2 workers throughout. WebKit runs used `nice -n 10`. I ran no full CI; I read the ticket 66 log.

### Verdict

**All 6 rulings are met. Each strengthened or new test fails on the old code, or on a mutation that models the regression it guards, and passes at HEAD.**

- **Ruling 1 (N5):** the 60vh cap is back, and the free-space cap still applies.
  - At 1180 × 820, the near-top `Library options` popover with tall content is 492 pt (60vh). At `66a293d` it was 724 pt.
  - With `--vv-height: 400px` (as with an on-screen keyboard) it shrinks to 304 pt (400 − 96). At `66a293d` it stayed at 724 pt.
  - A popover below a mid-screen chip still ends at y 796, 24 pt above the window bottom. A flipped popover still sits 7.7 pt above its trigger when 60vh caps its height.
- **B3 cross-check:** met.
  - B3's Pen options stay at 492 pt (default and fountain) on B3 plus this branch's overlay files, and the screenshots are byte-identical to B3 alone.
  - `b3-toolbar.spec.ts` (5/5) and `b3-tools.spec.ts` (4/4) pass on that code.
- **CI:** ticket 66 passed all 9 stages. E2E: 276 passed, 6 skipped, 0 failed.

**New issues:** 0 blocker, 0 major, 0 minor, 2 nits (N11, N12).

**What the user sees at HEAD:**
- Anchored popovers stop at 60 % of the window height (492 pt at 1180 × 820), so the page stays visible, as the design asks. They shrink further when `--vv-height` drops (real iPad unverified).
- Popovers sit 8 pt from their trigger, whether they open below or flip above, and never run off the window.
- Long content scrolls inside the popover, and the cut-off last line shows that it scrolls.
- Tree rows, chevrons, indent steps and outside-tap focus return are as in re-check 2. The stronger tests now guard them.

I found no regression in B9's own screens or in B3's toolbar popovers.

### Rulings

Mutation probes ran on chromium-landscape unless another project is named.
- "Old" means the file restored from `66a293d`.
- "Old spec" means `e2e/library-core.spec.ts` from `66a293d`; "new spec" is the HEAD file.

| Ruling | Fix evidence (file, lines) | Test | Mutation probe (old code → HEAD) | Result |
|---|---|---|---|---|
| 1 major: keep the 60vh cap (N5) | **`Popover.tsx` `computePopoverPosition`:** the flipped branch (`:85–92`) and the below branch (`:95–101`) return `'--popover-space'` (`:91`, `:100`) and no `maxBlockSize`. The no-anchor branch (`:62–71`) sets only the position. **CSS:** `Overlays.module.css:112` is `max-block-size: min(60vh, calc(var(--vv-height, 100dvh) - 96px), var(--popover-space, 100vh))`. | **`overlays.test.tsx:110`**, five cases, each asserting no inline `maxBlockSize`: no anchor (no `--popover-space`); below (`152px`, `644px`); flipped (`208px`, `564px`); a short window with a low anchor (flips, `98px`, `154px`) and with a high anchor (`112px`, `164px`). **`library-core.spec.ts:614`:** a 900 px spacer in the open `Library options` popover, height ≤ 493 (`:668`). Then a spacer in the quarantine popover below the Tall 05 chip, scrolled to bottom 460, with a popover bottom ≤ 797 (`:721`). | **Old `Popover.tsx` and `Overlays.module.css`:** unit **FAIL** at `:123` (expected `'644px'` to be undefined). E2E `:614` **FAIL** at `:668` (Expected ≤ 493, Received 724). **The CSS without `var(--popover-space, 100vh)`** (HEAD position code): E2E **FAIL** at `:721` (Received 960). PASS at HEAD. | **MET.** Both halves of the cap are guarded: 60vh by `:668` and the free space by `:721`. Nit **N12**. |
| 2 minor: screenshot record (N6) | `B9.md:92–101` lists the 12 shots by name and points to "Re-check 2 (2026-12-08)" in this file. | n/a | n/a | **MET.** The 12 names match the B9 files in `.shots/B9-recheck2/`. |
| 3 nit: flip rule (N7) | **`Popover.tsx:75–78`:** `spaceBelow = vh − bottomSafe − preferredTop`, `spaceAbove = anchor.top − gap − minTop` and `flipAbove = preferredTop + 200 > vh − bottomSafe && spaceAbove > spaceBelow`. That is the ruling's formula. | `overlays.test.tsx:142–148`: at vh 300, anchor top 60 opens below at `112px` with `164px` of space. | **Old flip rule** (`preferredTop + 200 > vh − bottomSafe` alone): unit **FAIL** at `:145` (expected undefined to be `'112px'`). PASS at HEAD. | **MET.** |
| 4a nit: signed gap (N8.1) | `library-core.spec.ts:497–499`: `gapBelow = popBox.y − chipBottom`, in [6, 10]. | `library-core.spec.ts:437` | **A below popover that overlaps its chip by 8 pt** (`top = max(minTop, anchor.bottom − gap)`): new spec **FAIL** at `:498` (gap −7.55); old spec PASS. PASS at HEAD. | **MET.** |
| 4b nit: touch tap (N8.2) | **`library-core.spec.ts:822`:** `useTouch = testInfo.project.use.hasTouch === true` (`:826`). The touch branch taps the trigger and the outside point with `page.touchscreen.tap` and calls no `focus()` (`:839–846`). The mouse path (`focus()`, `click`, `mouse.click`) is the `else` branch (`:847–852`). `toBeFocused` is at `:854`. | `library-core.spec.ts:822` | **A tap no longer focuses the trigger** (`onMouseDown` `preventDefault` on the `Library options` button; as on iPadOS Safari, a tap then leaves the button unfocused): new spec **FAIL** at `:854` ("inactive") on webkit-portrait and chromium-landscape; old spec PASS on both. **Both `mousedown` `preventDefault`s removed:** the new and the old spec both FAIL, so this probe does not separate them. PASS at HEAD. | **MET.** Nit **N11**: the mouse path never runs. |
| 4c nit: tree alignment (N8.3) | **`library-core.spec.ts:730`:** a third level (`Grandchild Folder`). The icon x must be the level-1 x + 16 × (level − 1), within 1 pt (`:774`). Every row must have the same disclosure x, within 1 pt (`:788`). | `library-core.spec.ts:730` | **A 20 pt indent step** (`--space-5` in `Sidebar.tsx`): new spec **FAIL** at `:774` (off by 4); old spec PASS. **Chevrons that follow the label** (`flex: 0 1 auto` on the label, no `margin-inline-start: auto` on `.treeDisclosure`): new spec **FAIL** at `:788` (off by 32); old spec PASS. PASS at HEAD. | **MET.** |
| 5 nit: note fixes (N9) | **`B9.md`:** `:104` "four items (N1, N2, N3, N4)"; `:140` the ruling 9 commit is `66a293d`; `:149` the ruling 3 proof is the `cff7465` `Sheet` failure, and the flipped-distance failure is credited to ruling 1's `:520`; `:92–101` the shot list. Each fix sits 4 lines below the line the ruling named, because the shot list grew. | n/a | n/a | **MET.** |
| 6 nit: one transition wait (N10) | **`e2e/support/axe.ts:27`:** `await settleTransitions(page, 2_000).catch(() => undefined);`, imported at `:2`. **`e2e/support/media.ts`** is unchanged: `settleTransitions` (`:19–36`) matches `constructor.name === 'CSSTransition'` with `playState === 'running'`. No feature check is needed: without the class, no name matches and the wait returns at once. | `shell.spec.ts` on webkit-landscape | **The wait removed** (`void settleTransitions;`): `shell.spec.ts:209` **FAIL** at its axe call (`:248`), with `[serious] color-contrast` on button labels sampled mid theme transition. Result: 4 passed, 1 failed, 1 skipped. `:29` passed in that run; the race depends on timing. PASS at HEAD (5 passed, 1 skipped). | **MET.** |

The fixer's mutation claim in `B9.md:170–172` matches my run (Expected ≤ 493, Received 724 at `:668`).

### Scope

`6d726dd` is the only fixer commit that touches code. It changes 5 files:
- `src/ui/overlays/Popover.tsx`, `Overlays.module.css` (1 line) and `overlays.test.tsx`;
- `e2e/library-core.spec.ts` and `e2e/support/axe.ts`.

`6f8503d` and `673787e` change only `docs/notes/B9.md`. The other non-doc changes in `66a293d..673787e` come from the integration merges `2a53726` and `1823fa5`: `.gitignore`, `scripts/ci-slot.sh` and `vitest.config.ts`. `e2e/support/media.ts` and `src/ui/overlays/Sheet.tsx` are unchanged.

### Commands and results

All runs are in the shared worktree at `673787e`, after `. scripts/env.sh`. `E2E_PORT=5879 E2E_WORKERS=2` throughout, with `--workers=2`.

| Command | Result |
|---|---|
| `timeout 600 npm run typecheck` | PASS, all 4 projects (16 s) |
| `timeout 600 npx eslint src/ui/overlays e2e/support/axe.ts e2e/support/media.ts e2e/library-core.spec.ts` | PASS, 0 problems (11 s) |
| `timeout 900 npx vitest run src/ui/overlays src/app/library --maxWorkers=2` | PASS: 5 files, 55 tests (overlays 11, Library 22, trash 11, projection 7, extensions 4) |
| `npm run build:e2e` | PASS (4 s) |
| `npx playwright test e2e/library-core.spec.ts --project=chromium-landscape` | **18 passed** (16.8 s) |
| `npx playwright test e2e/library-layout.spec.ts --project=chromium-landscape` | **3 passed** (14.9 s) |
| `npx playwright test e2e/u1-a11y-and-shell.spec.ts --project=chromium-landscape` | **13 passed** (47.1 s) |
| `nice -n 10 npx playwright test e2e/library-core.spec.ts --project=webkit-portrait -g <the 5 ruling tests>` | **5 passed** (14.5 s): `:437`, `:518`, `:614`, `:730` and `:822` |
| `nice -n 10 npx playwright test e2e/shell.spec.ts --project=webkit-landscape` (ruling 6) | **5 passed, 1 skipped** (11.8 s). `:168` skips on WebKit by its own `test.skip`. |

The webkit-portrait `-g` pattern was `outside tap|60vh cap|tree disclosure|quarantine popover`.

**Ticket 66 CI.** Log `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/b9-library-20261208-024041.log`. The run started at 03:06:47 UTC and ended "ALL STAGES PASSED · Total duration: 866.46s".
- **Commit:** the log does not name one. `673787e` was committed at 03:22, after the run, and differs from `1823fa5` only in `docs/notes/B9.md`. So the tested code is the HEAD code.

| Stage | Result | Time | Detail |
|---|---|---|---|
| 1/9 format:check | PASS | 8.04 s | |
| 2/9 lint | PASS | 39.57 s | |
| 3/9 typecheck | PASS | 12.94 s | 4 projects |
| 4/9 tokens:check | PASS | 0.54 s | |
| 5/9 test:coverage | PASS | 200.60 s | 87 files, 844 tests (node 708, jsdom 136), 0 skipped |
| 6/9 build | PASS | 5.20 s | |
| 7/9 e2e | PASS | 596.74 s | 276 passed, 6 skipped, 0 failed |
| 8/9 check:deps | PASS | 1.48 s | |
| 9/9 audit | PASS | 1.35 s | |

- **E2E per project (ran, skipped):**
  - webkit-landscape 78, 3; webkit-portrait 78, 3; chromium-landscape 81, 0;
  - webkit-pro13, webkit-1024, webkit-split and webkit-slim 9 each; chromium-desktop 3.
  - The ran counts add up to 276.
- **The 6 skips** are three Chromium-only tests on the two full WebKit projects: `harness.spec.ts:142`, `pwa-shell.spec.ts:582` and `shell.spec.ts:168`.
- **Ruling tests:** `library-core.spec.ts` passed 54 of 54 (18 tests on 3 projects). `:437`, `:518`, `:614`, `:730` and `:822` passed on all three.
- The stage list, times and totals in `B9.md:177–186` match the log.

### Probe measurements

All on chromium-landscape at 1180 × 820. The three columns are:
- **HEAD:** `673787e`.
- **Old:** HEAD with `Popover.tsx` and `Overlays.module.css` from `66a293d`.
- **No space cap:** HEAD with `var(--popover-space, 100vh)` dropped from the CSS.

| Case | HEAD | Old | No space cap |
|---|---|---|---|
| `Library options` near the top (trigger y 20–64, popover top 72), natural content | 462.78 tall; `--popover-space` 724px, computed max 492 | 462.78 tall; inline `724px` | not run |
| The same with 40 extra lines | **492** tall (no inline max; scrolls inside) | **724** tall | not run |
| The same with `--vv-height: 400px` | **304** tall (= 400 − 96) | **724** tall | not run |
| Quarantine popover below the Tall 05 chip (chip y 415.55–459.55, popover top 468) | gap 8.45; natural 185.66; tall **328**, bottom **796** | the same (inline `328px`) | tall 492, bottom **960**, 140 pt past the window |
| Flipped card menu (`Options for Card 08`, trigger top 566.73) | bottom 559, gap 7.73 | gap 8.28 (Card 08 sat elsewhere in the grid in that run, trigger top 731.28) | the same as HEAD |
| Flipped quarantine popover with tall content (chip top 562.73) | **492** tall, top 63, bottom 555, gap 7.73 | **671** tall, top 48, gap 8.28 (chip top 727.28 in that run) | the same as HEAD |

- **The `:614` part 2 flow** (no `Retry now` row): the chip moves from top 483.55 to 415.55 after `scrollBy`, and the spacer selector matches one element.
  - **HEAD:** the popover opens below, natural 129.66, tall 328, bottom 796 against the 797 limit.
  - **No space cap:** bottom 960.
- **Which cap wins:** 60vh near the top (492 < 724), the free space below a mid-screen chip (328 < 492) and `--vv-height` when it is smallest (304).
- **Document scroll (context for `:614` part 2):**
  - With the six Tall cards the document scrolls (scroll height 928, client height 820).
  - `window.scrollBy(0, 68)` moves the `h1` from y 27 to −41, while the sidebar stays in place.
  - No Library file changed in this round, so this is existing behaviour. It is how part 2 brings the chip to bottom 460.
- **Ruling 6:** right after `setColorScheme`, 15 `CSSTransition`s are running. `settleTransitions(page, 2000)` returns with 0 running after:
  - webkit-landscape: 176 ms (dark) and 227 ms (light);
  - chromium-landscape: 208 ms (dark) and 216 ms (light).

### Screenshots

These are in `.shots/B9-recheck3/` (gitignored, uncommitted). I took them on chromium-landscape at 1180 × 820 and inspected every one.

- `chromium-landscape-r3-library-options-1180-light.png`: the `Library options` menu, fully visible below its trigger.
- `chromium-landscape-r3-library-options-tall-1180-light.png`: the same popover with tall content, capped at 492 pt. The last line is cut at the bottom edge, which signals that it scrolls.
- `chromium-landscape-r3-quarantine-below-1180-light.png`: the quarantine popover 8.45 pt below the Tall 05 chip.
  - It is end-aligned with the chip, toward the non-writing side.
  - Title, body and `Retry now` are readable.
  - The Library header has scrolled out of view (see Document scroll).
- `chromium-landscape-r3-quarantine-below-tall-1180-light.png`: the same popover with tall content, capped at 328 pt. It ends at y 796, 24 pt above the window bottom. The glass faintly shows the cards beneath (U1 glass).
- `chromium-landscape-r3-card-menu-flipped-1180-light.png`: Card 08's menu, flipped, 7.7 pt above its trigger and partly over the sidebar. Card 08's "1 page · this minute" shows faintly through the menu's bottom padding (U1 glass, unchanged).
- `chromium-landscape-r3-quarantine-flipped-tall-1180-light.png`: the flipped quarantine popover with tall content. It is 492 pt tall (60vh) with its top at 63, and its bottom is still 7.7 pt above the chip.
- `chromium-landscape-b3-pen-options-default-b3-baseline-819b8bc.png`, `-default-with-b9-673787e.png`, `-fountain-b3-baseline-819b8bc.png` and `-fountain-with-b9-673787e.png`: B3's Pen options at 492 pt, with the stroke preview cut at the bottom edge.
  - Each pair is byte-identical.
  - In the fountain shots the selected `Fountain` label is dark, not accent purple (see Seen but not counted).

### B3 cross-check (coordinator decision)

`B9-fix3.md` replaces the combined full CI with this check: B3's Pen options on B3 plus this branch's overlay files stay at or under 60vh (492 pt at 820), and `e2e/b3-toolbar.spec.ts` and `e2e/b3-tools.spec.ts` pass on that code.

- **Setup.**
  - B3 was at `819b8bc` when I ran this. Its head is now `def66bb`, which changes only `docs/notes/B3.md`, so the code is the same.
  - The merge base with B9 is `9d186bd`. Against it, B3 changes nothing in `src/ui/overlays`, `package.json` or `package-lock.json`.
  - So "combined" means B3 plus `git checkout 673787e -- src/ui/overlays`. That brings in 4 files: `Popover.tsx`, `Overlays.module.css`, `Sheet.tsx` and `overlays.test.tsx`. I ran it in a scratch worktree, now removed.
- **Pen options at 1180 × 820.** The Pen button is at y 24–68 and the popover top at 76.

  | Build | Default pen | Fountain pen | Cap in force |
  |---|---|---|---|
  | B3 alone | 492 pt (content 688) | 492 pt (content 744) | CSS 60vh; no `--popover-space` |
  | B3 + B9 overlays | **492 pt** | **492 pt** | CSS 60vh; `--popover-space` 720px (= 820 − 24 − 76); no inline max |

  The screenshots of each pair are byte-identical (same SHA-1).
- **Tests on the combined code** (chromium-landscape, single-spec runs):
  - `b3-toolbar.spec.ts`: **5 passed** (37.8 s);
  - `b3-tools.spec.ts`: **4 passed** (17.6 s);
  - `vitest run src/ui/overlays`: 11 passed.
- **Verdict:** met. Ruling 1 no longer changes B3's popover height.

### New issues (most severe first)

#### N11. [nit] Ruling 4b's mouse path never runs

- **Where:** `e2e/library-core.spec.ts:847–852`, the `else` branch of `:839`.
- **What is wrong:**
  - The test picks one path per project from `testInfo.project.use.hasTouch` (`:826`).
  - `library-core.spec.ts` has no `@layout` or `@desktop` test. Only webkit-landscape, webkit-portrait and chromium-landscape run it, and all three set `hasTouch: true` (`playwright.config.ts:63`, `:73` and `:83`). chromium-desktop (`hasTouch: false`, `:137`) runs only `@desktop` tests.
  - So the mouse branch is dead code. The ruling's "keep the mouse path elsewhere" is met in the code but in no run. The suite no longer checks an outside click with a mouse or trackpad.
- **Evidence:**
  - Ticket 66 ran `:822` on the three touch projects only.
  - `B9.md:166` reports "full CI 8/8 projects". That is true of the whole CI but not of this spec.
- **Reach:** small.
  - The unit test `overlays.test.tsx:151` still checks the backdrop `mousedown` with mouse events.
  - Playwright's taps also fire the compatibility `mousedown`: removing the `preventDefault`s fails the touch path.
- **Suggested fix:** run both passes on every project: the touch pass when `hasTouch`, then a mouse pass (`moreBtn.click()` and `page.mouse.click`). Playwright accepts mouse input in a touch context. Or tag a mouse copy `@desktop`, so that chromium-desktop runs it.

#### N12. [nit] The ruling 1 E2E case could pass without testing anything after a later change

- **Where:** `e2e/library-core.spec.ts:614`: the two `page.evaluate` blocks at `:651–665` and `:704–718`, and the check at `:721`.
- **What is wrong:**
  - Both spacer appends sit inside `if (dlg)`. Their CSS selectors can stop matching without an error:
    - `[role="dialog"][aria-label="Library options"]` (`:658`), for example if the popover moves to `aria-labelledby`;
    - `[role="dialog"][aria-modal="false"]` (`:711`), for example if another non-modal dialog comes first.
  - Without the spacer, both checks pass on natural heights: 462.78 ≤ 493, and a bottom of 597.66 ≤ 797.
  - Part 2 never checks that the popover opened below the chip. A popover that flipped above would pass trivially, because its bottom is always above the chip.
- **Evidence:** today the case does test both halves. The old code fails it at `:668`, and the CSS without the space cap fails it at `:721`, which shows that both selectors match.
- **Suggested fix:**
  - Return a boolean from each `evaluate` and `expect` it to be true.
  - After the append, assert `scrollHeight > clientHeight`, so the cap is actually reached.
  - In part 2, assert that `quarBox.y − chipBottom` is in [6, 10], as `:497–499` does.

### Checked and fine

- **Ruling 1 placement:**
  - The no-anchor branch is unchanged apart from the CSS fallback (`100vh`).
  - A flipped popover keeps its bottom edge pinned when 60vh caps it (quarantine: 492 tall, gap 7.73).
  - A popover below its trigger keeps the 8 pt gap (8.45).
  - The handedness side (`Popover.tsx:80–83`) is unchanged.
- **Ruling 3** changes nothing at the Playwright window sizes. For a 44 pt trigger at vh ≥ 532, the room above was already the larger whenever the old rule flipped.
- **Ruling 4:** each strengthened test fails on a regression that the old test let through (4a, 4b no-focus, 4c indent and 4c chevrons).
- **Ruling 6:** the wait still cannot hide a steady-state violation.
  - On timeout, `.catch` swallows only the wait. `analyze()` and the unchanged `toEqual([])` assertion then run as before (`axe.ts:27–38`).
  - The predicate now has one definition (`media.ts:19`).
- **The fixer's note:** "Review fixes 3 (2026-12-08)" (`B9.md:158–186`) maps every ruling to commits and tests. Its mutation proof and CI summary match my run and the log, apart from the "8/8 projects" wording (N11).
- **No regression** in the B9 shots, and B3's Pen options are unchanged.
- **"Done means" in `B9-fix3.md`:** every item holds. The focused checks are green (Commands and results), the full CI passed once through the queue (ticket 66), and `B9.md` has the "Review fixes 3" section.

### Seen but not counted

These are outside the rulings and come from U1.

- **`SegmentedControl` hover:** a hovered selected segment shows primary text, not accent.
  - `.segBtn:hover:not(:disabled)` (`src/ui/primitives/Forms.module.css:38`, specificity 0,3,0) outranks `.segBtnActive` (`:42`, 0,1,0). It dates from `72df4c3` (U1).
  - B3's fountain shots show it, most likely because the probe's click leaves the pointer over the segment. I inferred that from the CSS and did not probe it separately.
  - On iPad it would show with trackpad or Pencil hover, and perhaps as sticky hover after a tap (unverified).
  - **Suggested fix:** `.segBtn:not(.segBtnActive):hover:not(:disabled)`, or wrap the hover rule in `@media (hover: hover)`.
- **`OverlayHost` return target:** `src/ui/overlays/OverlayHost.tsx:70` records `document.activeElement` as the return target (`:76`).
  - iPadOS and macOS Safari do not focus a `<button>` on tap or click (MDN, "Clicking and focus": https://developer.mozilla.org/en-US/docs/Web/HTML/Element/button#clicking_and_focus). So on a real iPad, focus may land on `<body>` after an outside tap or `Escape`.
  - Playwright's WebKit focuses a tapped button: `:822` passes on webkit-portrait without `focus()`. So the suite cannot show this.
  - The 4b no-focus probe shows that `:822` would catch it if the engine behaved like Safari.
  - **Suggested follow-up:** pass the trigger element as an explicit return target (a U1 follow-up or Q2).
- **Glass:** text under a menu shows faintly through it (U1 glass, noted in re-check 2).

### Unverified

- **No iPad here.** Unverified on a real device:
  - tap focus and focus return on iPadOS Safari (see `OverlayHost` above);
  - whether `window.innerHeight` and `--vv-height` follow the on-screen keyboard, which the restored cap uses again;
  - the smallest Stage Manager window height, where ruling 3 matters.
- **B3 numbers** use B3 at `819b8bc`. `def66bb` changes only `docs/notes/B3.md`.
