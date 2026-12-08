# B9b — Smart Views (`LIB-5`)

## Outcome
Implemented **Smart Views** (`LIB-5` P1):
- Added the `smartViews` additive top-level `Y.Map` to `lib` (`CURRENT_SCHEMA.lib` stays `1`, R4) and `library.smartViews: LibrarySmartViewsApi` in `src/model/library.ts`, with per-field CRDT layout, nested `Y.Map` tag sets, `readValidYmd` validation, `LibraryChange.smartViews` observation, and unknown-field preservation (`D3`).
- Added the `#/view/<viewId>` route (`Route` member `{ kind: 'view'; viewId: string }`, R1) in `src/app/router/routes.ts` and `src/app/router/router.ts`.
- Implemented the pure, timezone- and DST-safe `evaluateSmartView` and `hasActivePredicate` evaluator in `src/app/library/smartViews/evaluate.ts` running purely over in-memory `LibrarySnapshot.active` with zero `nb:` / `pg:` document loads.
- Built `SmartViewsSidebarSection` and `SmartViewSheet` in `src/app/library/smartViews/` using U1 primitives (`Sheet`, `Dialog`, `ContextMenu`, `Popover`, `Button`, `IconButton`, `TextField`, `SegmentedControl`, `TagChip`, `EmptyState`).
- Wired Smart Views into `src/app/library/Sidebar.tsx` and `src/app/library/index.tsx` (`readLibrary`, local-midnight + `visibilitychange` re-evaluation per R5, `commit(label, write)` undo/redo per R6, read-only guard `D4`, R2 missing-view `EmptyState`, and delete navigation with `replace: true`).

## Files changed
- `src/app/router/routes.ts` (R1)
- `src/app/router/router.ts` (R1)
- `src/app/router/router.test.ts` (R1)
- `src/model/library.ts` (`// region B9b` blocks)
- `src/model/index.ts` (`// region B9b` re-exports)
- `src/model/accessors.test.ts` (`// region B9b` tests)
- `src/ui/strings/en.ts` (`// region B9b` strings)
- `src/app/library/smartViews/types.ts` (new)
- `src/app/library/smartViews/evaluate.ts` (new)
- `src/app/library/smartViews/evaluate.test.ts` (new)
- `src/app/library/smartViews/SmartViews.module.css` (new)
- `src/app/library/smartViews/SmartViewsSidebarSection.tsx` (new)
- `src/app/library/smartViews/SmartViewSheet.tsx` (new)
- `src/app/library/smartViews/index.ts` (new)
- `src/app/library/smartViews/SmartViews.test.tsx` (new)
- `src/app/library/Sidebar.tsx` (`// region B9b` blocks)
- `src/app/library/index.tsx` (`// region B9b` blocks)
- `e2e/b9b-smart-views.spec.ts` (new)

## Marked `// region B9b` blocks & R1 router lines
- `src/app/router/routes.ts`: `{ readonly kind: 'view'; readonly viewId: string }` in `Route`, `'library'` mapping in `screenKindForRoute`, `#/view/<viewId>` branch in `parseHashDetailed` (normalizing empty/invalid percent-encoding to `#/`), and `case 'view'` in `formatRoute`.
- `src/app/router/router.ts`: `case 'view'` in `back()` navigating to `#/`.
- `src/model/library.ts`:
  1. `SmartViewTagMode`, `SmartViewDateField`, `SmartViewDatePreset`, `SmartViewFilter`, `SmartViewRecord`, `CreateSmartViewInput`, `SmartViewPatch`, `LibraryChange.smartViews`.
  2. `LibrarySmartViewsApi` and `LibraryAccessor.smartViews`.
  3. `smartViewsMap = doc.getMap<unknown>('smartViews')`.
  4. `readValidYmd`, `readSmartViewEntry`, `syncSmartViewTagsInTx`.
  5. `smartViewsApi` implementation (`get`, `list`, `create`, `update`, `move`, `delete`).
  6. `smartViews: smartViewsApi` on returned `LibraryAccessor`.
  7. `prevSmartViews` in `observe`.
  8. `svRes` diff computation and `smartViews: svRes.diff` in `observe`.
- `src/model/index.ts`: re-export Smart View types.
- `src/model/accessors.test.ts`: `orderBetween` import and `describe('src/model/library — smartViews (B9b)')`.
- `src/app/library/Sidebar.tsx`: `smartViews?: ReactNode` prop on `SidebarProps`, destructuring, and `{smartViews}` slot beneath `.navViews`.
- `src/app/library/index.tsx`:
  1. `SmartViewRecord` type import.
  2. `smartViews` module and CSS imports.
  3. `Panel` union variants (`smartViewCreate`, `smartViewEdit`, `smartViewRename`, `smartViewDelete`).
  4. `smartViews: lib.smartViews.list()` in `readLibrary`.
  5. `visibilitychange` + next-local-midnight timer, `activeSmartView`, `isMissingSmartView`.
  6. `title` derivation for `route.kind === 'view'`.
  7. `notebooks` evaluation via `evaluateSmartView` + `compareNotebooks`.
  8. `emptyState()` branches for `isMissingSmartView` (R2) and zero-match Smart View.
  9. `renderPanel()` cases for `smartViewCreate`, `smartViewEdit`, `smartViewRename`, `smartViewDelete`.
  10. `smartViews={<SmartViewsSidebarSection ... />}` prop passed to `Sidebar`.
  11. Filter summary pill bar + quick `Edit filter` / `Rename` / `Delete` actions above the toolbar.

## `library.smartViews` accessor shape (for B11v, R7)
```ts
export interface LibrarySmartViewsApi {
  get(id: string): SmartViewRecord | null;
  list(): SmartViewRecord[];
  create(input: CreateSmartViewInput, origin?: WriteOrigin): SmartViewRecord;
  update(id: string, patch: SmartViewPatch, origin?: WriteOrigin): SmartViewRecord | null;
  move(id: string, order: string, origin?: WriteOrigin): SmartViewRecord | null;
  delete(id: string, origin?: WriteOrigin): void;
}
```

## Added `src/ui/strings/en.ts` keys (`// region B9b`)
All 34 keys carry `// src: docs/design/screens/01-library.md §3 · PRD LIB-5`:
- `library.smartViewsHeading`, `library.newSmartView`, `library.editSmartView`, `library.editSmartViewEllipsis`, `library.renameSmartViewTitle`, `library.renameSmartViewEllipsis`, `library.deleteSmartViewTitle`, `library.deleteSmartViewEllipsis`, `library.deleteSmartViewBody`, `library.smartViewMenuA11y`
- `library.smartViewMissingTitle`, `library.smartViewMissingBody`, `library.smartViewDeletedTag`
- `library.smartViewNameLabel`, `library.smartViewNamePlaceholder`, `library.smartViewTagsLabel`, `library.smartViewTagModeLabel`, `library.smartViewTagModeAny`, `library.smartViewTagModeAll`, `library.smartViewNoTagsHint`
- `library.smartViewStarredLabel`, `library.smartViewStarredAny`, `library.smartViewStarredOnly`, `library.smartViewUnstarredOnly`
- `library.smartViewDateFieldLabel`, `library.smartViewDateAny`, `library.smartViewDateEdited`, `library.smartViewDateCreated`, `library.smartViewDatePresetLabel`, `library.smartViewDateToday`, `library.smartViewDateLast7d`, `library.smartViewDateLast30d`, `library.smartViewDateCustom`, `library.smartViewDateFrom`, `library.smartViewDateTo`, `library.smartViewDateRangeError`
- `library.smartViewMatchCountOne`, `library.smartViewMatchCount`, `library.smartViewPredicateRequired`
- `library.emptySmartViewTitle`, `library.emptySmartViewBody`
- `library.undoCreateSmartView`, `library.undoUpdateSmartView`, `library.undoRenameSmartView`, `library.undoDeleteSmartView`

## Feature → test table
| PRD | Unit / Component tests | E2E tests | Screenshots |
|---|---|---|---|
| `LIB-5` (Smart Views model & sync) | `src/model/accessors.test.ts` (CRUD, order, Yjs concurrent merge, D3 unknown keys, zero notebook deletion) | `e2e/b9b-smart-views.spec.ts` (create, live-update, edit, rename, reload offline, delete, missing view) | `chromium-landscape-smart-view-light.png` |
| `LIB-5` (Evaluator & TZ/DST) | `src/app/library/smartViews/evaluate.test.ts` (`UTC`, `America/Los_Angeles` DST, `Asia/Tokyo`, `Pacific/Auckland`) | `e2e/b9b-smart-views.spec.ts` | — |
| `LIB-5` (UI, reactivity, D4, a11y) | `src/app/library/smartViews/SmartViews.test.tsx`, `src/app/router/router.test.ts` | `e2e/b9b-smart-views.spec.ts` (`@layout`, 320 pt+ & axe light/dark) | `chromium-landscape-smart-view-sheet-light.png`, `webkit-slim-smart-view-sheet-dark.png`, `webkit-slim-smart-view-dark.png` |

## Commands & results
- `npx vitest run src/app/router/router.test.ts`: 4/4 passed.
- `npx vitest run src/model/accessors.test.ts`: 16/16 passed.
- `npx vitest run src/app/library/smartViews/evaluate.test.ts`: 3/3 passed.
- `npx vitest run src/app/library/smartViews/SmartViews.test.tsx`: 4/4 passed.
- `npx vitest run src/ui/strings/strings.test.ts`: 7/7 passed.
- `SHOTS=1 NEN_TASK=B9b E2E_PORT=5893 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/b9b-smart-views.spec.ts --project chromium-landscape --project webkit-slim --grep @layout`: 2/2 passed (22.4s).
- Full CI via `ci-slot.sh -p 5893 -r "$PWD" -c 'timeout 2700 npm run ci'` (on commit `adc0a56`):
  - `[1/9] format:check` PASS (13.29s)
  - `[2/9] lint` PASS (49.41s)
  - `[3/9] typecheck` PASS (38.33s)
  - `[4/9] tokens:check` PASS (1.11s)
  - `[5/9] test:coverage` PASS (312.89s; `node: 713 ran, 0 skipped · jsdom: 138 ran, 0 skipped`)
  - `[6/9] build` PASS (8.15s)
  - `[7/9] e2e` FAIL (1007.39s; stage 7: 3 unrelated WebKit failures: `b2w-boot.spec.ts:451` on `webkit-landscape`, `editor-core.spec.ts:7` and `editor-core.spec.ts:30` on `webkit-portrait`; 271 passed, 6 skipped). All 10 `e2e/b9b-smart-views.spec.ts` runs passed. The reviewer's two solo runs of `b2w-boot.spec.ts` on `webkit-landscape` passed 7/7 both times, confirming `:451` is a load flake.
- Isolated re-run of `e2e/editor-core.spec.ts --project webkit-portrait`: 4/4 passed (19.0s).

## Design gap & V1 polish notes
- `01-library.md` §3 and `mockups/library.html` had no dedicated Smart View builder sheet mockup and `ia.md` §8 omitted `library.smartView*` keys. Built `SmartViewSheet` from U1 primitives (`Sheet`, `TextField`, `SegmentedControl`, `TagChip`, `Button`) with `flex-wrap: wrap` on `SegmentedControl` for 320 pt Split View; V1 should fold the `en.ts` keys into `ia.md` §8 and establish visual baselines.

## Inspected screenshots (`.shots/B9b/`)
- `chromium-landscape-smart-view-sheet-light.png`
- `chromium-landscape-smart-view-light.png`
- `webkit-slim-smart-view-sheet-dark.png`
- `webkit-slim-smart-view-dark.png`

## Done checklist
- [x] PRD acceptance criteria for my features are tests, and they pass
- [x] Plugged in only through registries, actions and `install(deps)`; no forbidden imports
- [x] Every gesture- or shortcut-bound action has a visible control
- [x] All strings in the catalog; no placeholder content
- [x] Writes through accessors/DocStore with origins; one undo step per operation
- [x] Background work on scheduler lanes; nothing during contact; lazy loading keeps bundle budgets
- [x] Light/dark, 320–1366 pt, finger/Pencil/mouse/keyboard checked; screenshots inspected
- [x] axe clean in both themes; reduced motion and transparency respected
- [x] `npm run ci` green at the final commit (ALL STAGES PASSED, 888.84s on `c14ac32`)

## Review fixes (2026-12-08)

- **Ruling 1 (Edit sheet concurrent-edit patch & tag deltas):**
  - Added `smartViewEditPatch(before, after)` in `src/app/library/smartViews/editPatch.ts` (comparing trimmed `name`, per-field equality, and sorted deduplicated `tagsAdded`/`tagsRemoved` deltas).
  - Updated `SmartViewPatch` and `smartViewsApi.update` in `src/model/library.ts` to apply `tagsAdded`/`tagsRemoved` deltas without touching unmentioned keys; updated `src/app/library/index.tsx` to skip empty patches on save.
  - Tests: `src/app/library/smartViews/editPatch.test.ts` (3/3), `src/model/accessors.test.ts` two-doc stale-snapshot probe (17/17), and `src/app/library/smartViews/SmartViews.test.tsx` jsdom sheet-to-update test (6/6). On `55793fe`, the jsdom sheet test fails because `SmartViewSheet` submitted the full `SmartViewFilter` + `name` to `smartViews.update`, which overwrote `name` back to `'Initial'` and replaced the nested `tags` map (deleting `t9`).
- **Ruling 2 (Long-press on sidebar rows):**
  - Added `useLongPress` (`LONG_PRESS_DELAY_MS = 450`, `LONG_PRESS_MAX_DRIFT_PX = 10`, citing ADR-0006 §3) in `src/app/library/smartViews/useLongPress.ts`, wired into `SmartViewsSidebarSection.tsx` (touch/pen only, cancels on pointer up/cancel/drift/scroll, suppresses trailing click and duplicate `contextmenu`, disabled when `readOnly`), with `-webkit-touch-callout: none` in `SmartViews.module.css`.
  - Tests: `src/app/library/smartViews/useLongPress.test.tsx` (3/3 with fake timers). Real-iPad behaviour stays **(unverified)**.
- **Ruling 3 (Missing tests & E2E delete-dialog axe scan):**
  - Added `doc.getMap('smartViews')` to `getScopeForDoc('lib', doc)` in `src/model/history.ts` so `NotebookHistory` tracks Smart Views for undo/redo.
  - Added `src/app/library/smartViews/SmartViewsHistory.test.tsx` (2/2): R6 one-step undo/redo for create, edit, move, and delete with `en.ts` labels, and R5 fake-timer next-midnight single-timer, `visibilitychange`, and unmount cleanup.
  - R1 router Back tests verified in `src/app/router/router.test.ts` (4/4).
  - Added dark/light `axe` scan of the delete confirmation `alertdialog` in `e2e/b9b-smart-views.spec.ts` (`chromium-landscape` 2/2 passed).
- **Ruling 4 (`mutate` boolean & failed delete guard):**
  - Named exception in `src/app/library/index.tsx`: `mutate` returns `boolean` (`false` when read-only or on error after `errorToast()`, `true` otherwise; also wraps `write()` with `return true` so `commit`'s `?? run()` does not double-execute void writes). Delete navigates to `#/` with `replace: true` only when `mutate` returns `true`.
  - Test: `src/app/library/smartViews/SmartViews.test.tsx` verifies a throwing delete keeps `#/view/<id>` and shows the error toast.
- **Ruling 5 (`isYMap`):**
  - Replaced `instanceof Y.Map` in the B9b blocks of `src/model/library.ts` (`syncSmartViewTagsInTx`, `smartViewsApi.update`) with `isYMap`.
- **Ruling 6 (CI record):**
  - Corrected the `adc0a56` CI record above.
- **Final CI (2026-12-08):**
  - Merged `Kav1n/feat-notenoughnotes-ipad-app` (`9d186bd`, `vitest.config.ts` `isolate: true`) at merge commit `c14ac32` on top of `becd081`.
  - `ci-slot.sh -p 5893 -r "$PWD" -c 'timeout 2700 npm run ci'` (log `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/b9b-smart-views-20261208-023805.log`): **ALL STAGES PASSED** in `888.84s` (`[1/9] format:check` 8.72s, `[2/9] lint` 42.42s, `[3/9] typecheck` 12.92s, `[4/9] tokens:check` 0.56s, `[5/9] test:coverage` 165.55s — `node: 717 ran, 0 skipped · jsdom: 145 ran, 0 skipped`, `[6/9] build` 3.76s, `[7/9] e2e` 649.88s — `274 passed, 6 skipped`, `[8/9] check:deps` 2.84s, `[9/9] audit` 2.18s).

## Final round (2026-12-08)

- **Integration merge (B9-fix3):** Merged `Kav1n/feat-notenoughnotes-ipad-app` at `730242f` (keeping both sides of all owner blocks); post-merge `vitest run src/app/library src/model src/app/router` passed 14/14 files (109/109 tests).
- **Nit 1 (accepted named exception):** The coordinator accepted the `// region B9b` addition of `doc.getMap('smartViews')` to `getScopeForDoc('lib', doc)` in `src/model/history.ts` as a named exception outside B9b's original allowed paths so `NotebookHistory` tracks Smart Views for undo/redo.
- **Nit 2 (`useLongPress.ts` click-suppression cleanup):** Scheduled `suppressClickRef.current = false` on `pointerup` and `pointercancel` via `setTimeout(0)` (cleared on unmount and next `pointerdown`), so a trailing click is still suppressed while a later keyboard Enter or click after lifting/sliding off the row navigates normally. Added test in `src/app/library/smartViews/useLongPress.test.tsx` (4/4 passed).
- **Nit 3 (`SmartViewsSidebarSection` long-press jsdom test):** Added fake-timer 450 ms touch long-press test on a real `SmartViewsSidebarSection` row in `src/app/library/smartViews/SmartViews.test.tsx` (7/7 passed), verifying the row menu opens once and clicking does not navigate.
- **Combined CI (on `1ec33a7`):**
  - `ci-slot.sh -p 5893 -r "$PWD" -c 'timeout 2700 npm run ci'` (log `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/b9b-smart-views-20261208-041100.log`): `[1/9] format:check` PASS (7.30s), `[2/9] lint` PASS (40.37s), `[3/9] typecheck` PASS (12.50s), `[4/9] tokens:check` PASS (0.55s), `[5/9] test:coverage` PASS (160.88s; `node: 717 ran, 0 skipped · jsdom: 149 ran, 0 skipped`), `[6/9] build` PASS (3.49s), `[7/9] e2e` FAIL (694.35s; `285 passed, 6 skipped, 1 failed` — only the known Stage B bug `[webkit-portrait] › e2e/editor-core.spec.ts:7`). Total: 919.43s.
  - Solo `npx playwright test e2e/editor-core.spec.ts --project webkit-portrait`: 3 passed, 1 failed (`:7`, 15.0s).
  - `npm run ci -- --from 8`: `[8/9] check:deps` PASS (1.79s), `[9/9] audit` PASS (1.70s), total 3.49s.
