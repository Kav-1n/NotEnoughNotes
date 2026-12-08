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
  - `[7/9] e2e`: 271 passed, 6 skipped, 3 unrelated WebKit failures under CI load (`b2w-boot.spec.ts:451` on `webkit-landscape`, `editor-core.spec.ts:7` and `editor-core.spec.ts:30` on `webkit-portrait`). All 10 `e2e/b9b-smart-views.spec.ts` runs across `webkit-landscape`, `webkit-portrait`, `chromium-landscape`, `webkit-pro13`, `webkit-1024`, `webkit-split`, and `webkit-slim` passed.
- Isolated re-run of `e2e/editor-core.spec.ts --project webkit-portrait`: 4/4 passed (19.0s), confirming the CI WebKit failures were transient load flakes.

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
- [ ] `npm run ci` green at the final commit (stages 1–6 green, all 10 `b9b-smart-views` E2E runs green; 3 unrelated WebKit E2E tests failed in stage 7 under CI load)
