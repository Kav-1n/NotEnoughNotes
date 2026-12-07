# B9b — Smart Views

- **Agent / model:** Antigravity `gemini-4-hydrogen` (high)
- **Worktree:** `b9b-smart-views`, a new child branch of `Kav1n/feat-notenoughnotes-ipad-app`
  (`E2E_PORT = 5893`, `E2E_WORKERS = 2`)
- **Reviewer:** `claude-sonnet-5-5` (high) (`reviews/B9b-review.md`)
- **Date:** 2026-12-07 · **Depends on:** B9 merged (and so B1a, B1b, B2, B2w, U1, B14) · **Blocks:** Q2
  (accessibility audit), V1 (visual baselines and Smart Views design polish)

Follow `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md`.

## Coordinator rulings (2026-12-07; binding, they override the text below where it differs)

- **R1 Route, not component state.** A Smart View is the library route `#/view/<viewId>`, a `Route` member
  `{ kind: 'view'; viewId: string }` built exactly like `#/tag/<id>`: parse a non-empty decoded id (anything else
  normalises to `#/`), format `#/view/${encodeURIComponent(viewId)}`, map it to `'library'` in `screenKindForRoute` (so
  `isLibraryFamilyRoute` holds and the Editor's Back returns to the view), and send `back()` from a view to `#/` as
  tag, starred, recent and trash do. Named exception: B9b edits `src/app/router/routes.ts`, `router.ts` and
  `router.test.ts` only for this member. Router tests: parse and format round trip with percent-encoding, an empty id
  normalises, Back from a view, and Editor Back to a view. Reload and deep links then work as they do for tags. There
  is no `activeSmartViewId` state: sidebar rows navigate to the route and carry `aria-current="page"` when it matches,
  and choosing a built-in view, folder or tag simply navigates away. The coordinator has amended ADR-0002 §4, `ia.md`
  §1.1 and the routes line of `01-library.md`.
- **R2 Missing view.** An unknown or deleted id (a deep link, or a delete on another device while the view is open)
  renders U1's `EmptyState` (`library.smartViewMissingTitle`, `library.smartViewMissingBody`, action **All notebooks**
  to `#/`) and updates live if the view arrives by sync. It never redirects on its own. Deleting the open view on this
  device navigates to `#/` with `replace: true`.
- **R3 Marked blocks.** B9b writes its own fenced `// region B9b` … `// endregion B9b` blocks (as many small ones as
  needed) in `src/model/library.ts`, `src/model/index.ts`, `src/model/accessors.test.ts`,
  `src/app/library/Sidebar.tsx` and `src/app/library/index.tsx`, plus the import lines those blocks need. The note
  lists every block and its purpose. `en.ts` uses the empty `// region B9b` block that the coordinator adds after B9
  merges. `LibraryChange.smartViews` is a required field (only `library.ts` builds a `LibraryChange`).
- **R4 Schema.** Confirmed: `CURRENT_SCHEMA.lib` stays `1` and `smartViews` is an additive top-level map (the
  coordinator has amended ADR-0003 §2). Reading never writes: `doc.getMap('smartViews')` creates no update, and
  nothing is written while `isReadOnly('lib')`. Every field falls back to its default on bad data. A filter with no
  active predicate (possible only from another device or a bug, because Save needs one) matches every active notebook.
  Tag ids that no longer name a live tag are kept, evaluated as stored, and shown in the sheet as a removable chip
  (`library.smartViewDeletedTag`). Nothing is rewritten automatically.
- **R5 Dates.** `nowMs` comes from `services.clock.now()`. Relative presets are re-evaluated when the local date
  changes while the app is open: on `visibilitychange` to visible and at the next local midnight (one timer, cleared on
  unmount). `dateFrom` and `dateTo` are stored only as valid `YYYY-MM-DD` strings (otherwise `null`), and both bounds
  are inclusive.
- **R6 Writes.** Confirmed: every create, update, move and delete goes through B9's `commit(label, write)` helper, so
  library undo, redo and sync behave as they do for folders and tags. Undo labels are new `en.ts` keys.
- **R7 Backups.** B11v's `.nenbackup` import copies Smart Views through `library.smartViews` (remapping tag ids). Keep
  the accessor shape stable and document it in the note.
- **R8 Tests.** Use the repo's real Playwright projects: `e2e/b9b-smart-views.spec.ts` runs on the default projects
  (webkit-landscape, webkit-portrait, chromium-landscape), and the 320 pt overflow check is a separate test tagged
  `@layout` (it runs in webkit-split and webkit-slim). Focused single-spec runs need no queue. The gate is one full CI
  through `scripts/ci-slot.sh -p 5893`.

## Goal

Build **Smart Views** (`LIB-5` P1 Smart Views half; Quick Note is B9's): saved library filters combining `#tag`
(`any` / `all`), starred (`true` / `false` / `any`), and timezone-safe date predicates (`edited` or `created` across
`today`, `last7d`, `last30d`, or `custom` `YYYY-MM-DD` bounds) stored in the synced `lib` document (`ADR-0003` §2 as
amended), evaluated live over B9's in-memory `LibrarySnapshot` with zero per-notebook document loads, and surfaced in
a Sidebar section and result view that reuse B9's grid/list layout, sort, and batch actions.

## Read (in this order; stop when you have what you need)

1. `AGENTS.md`, `docs/task-specs/_build-common.md`, `docs/task-specs/_feature-common.md`.
2. `docs/PRD.md` §5.1 (`LIB-3`, `LIB-5`), §7.2, §7.3; `docs/adr/0003-document-model-storage-history.md` §§1, 2, 4, 8;
   `docs/ARCHITECTURE.md` §§2, 6, 9.
3. `docs/task-specs/B9.md` (seams, projection, Out of scope) and `docs/task-specs/B2.md` (`lib` accessors, migrations,
   owner blocks).
4. Merged code in `src/model/library.ts`, `src/model/migrations.ts`, `src/model/index.ts`, `src/app/library/**`
   (`Sidebar.tsx`, `index.tsx`, `projection.ts`, `OperationSheet.tsx`, `VirtualCollection.tsx`, `NotebookCard.tsx`,
   `extensions.ts`), `src/ui/strings/en.ts`, `src/ui/icons/Icon.tsx`, `src/ui/strings/format.ts`.
5. `docs/design/screens/01-library.md` (all, especially §3 Sidebar item 3), `docs/design/components.md`,
   `docs/design/ia.md` §8, `docs/design/mockups/library.html`.

## Allowed paths

- `src/app/library/smartViews/**` (`index.ts`, `types.ts`, `evaluate.ts`, `SmartViewSheet.tsx`,
  `SmartViewsSidebarSection.tsx`, `SmartViews.module.css`, and `*.test.ts(x)`).
- Marked `// B9b` blocks in:
  - `src/model/library.ts`, `src/model/index.ts`, and `src/model/accessors.test.ts` (adding `LibrarySmartViewsApi`,
    `SmartViewRecord`, `SmartViewFilter`, `CreateSmartViewInput`, `SmartViewPatch`, and `LibraryChange.smartViews`).
  - `src/app/library/Sidebar.tsx` and `src/app/library/index.tsx` (mounting the Smart Views sidebar section beneath
    built-in views and feeding the `#/view/<viewId>` route's Smart View, header actions, and filtered notebooks into
    B9's collection view; R1, R3).
  - `src/ui/strings/en.ts` (`// region B9b` block; every key must carry a `// src:` citation comment).
- `e2e/b9b-smart-views.spec.ts`; `docs/notes/B9b.md`.
- **Not B9b's:** any other file in `src/app/library/**`; `src/app/router/**` (except R1); `src/storage/**`;
  `src/sync/**`; `src/engine/**`; `src/features/**`; `package.json` or lockfiles.

## Deliverables

### 1. `lib` schema & B2 accessor (`src/model/library.ts` `// B9b` block; ADR-0003 §2 amendment)

- **Top-level map in `lib`:** `doc.getMap<unknown>('smartViews')` (`Y.Map<smartViewId, Y.Map<unknown>>`).
  `CURRENT_SCHEMA.lib` remains `1`: `smartViews` is an additive top-level `Y.Map` initialized on demand by `libraryOf`,
  so v1 readers ignore it while `DocStore` preserves unknown maps and keys byte-for-byte (`D3`, `D4`;
  R4).
- **Per-field CRDT layout (`SmartViewRecord`):** Each `smartViews.get(id)` entry is a `Y.Map<unknown>` storing fields
  as separate keys so concurrent edits on two devices (e.g. rename on Device A vs tag or order update on Device B)
  merge per-field without clobbering each other:
  - `name`: `string` (trimmed non-empty; defaults to `'Smart View'` if missing/blank; LWW via `Y.Map.set`).
  - `order`: `string` (fractional-indexing key from `orderBetween`, validated with `isValidOrderKey`, fallback `'a0'`,
    sorted deterministically by `compareOrderAndId(a.order, a.id, b.order, b.id)`).
  - `createdAt`: `HlcTimestamp` (validated via `readObservedHlc`, advancing the accessor's HLC clock on read).
  - `tags`: nested `Y.Map<tagId, true>` (same conflict-free set pattern as `notebooks.tags` in `src/model/library.ts`,
    returned as a sorted `readonly string[]` on read; concurrent tag additions on two devices both survive).
  - `tagMode`: `'any' | 'all'` (defaults to `'any'`).
  - `starred`: `boolean | null` (`true` = starred only, `false` = unstarred only, `null` = either; default `null`).
  - `dateField`: `'edited' | 'created' | null` (default `null`).
  - `datePreset`: `'today' | 'last7d' | 'last30d' | 'custom' | null` (default `null`).
  - `dateFrom`: `string | null` (ISO local calendar date `'YYYY-MM-DD'` or `null`).
  - `dateTo`: `string | null` (ISO local calendar date `'YYYY-MM-DD'` or `null`).
  - Unknown keys on any `smartViews` entry `Y.Map` are never deleted during `update` or `move` (`D3`).
- **Accessor API (`library.smartViews: LibrarySmartViewsApi`):**
  - `get(id: string): SmartViewRecord | null` and `list(): SmartViewRecord[]` (sorted by `compareOrderAndId`).
  - `create(input: CreateSmartViewInput, origin?: WriteOrigin): SmartViewRecord` (generates `id = input.id ?? newId()`,
    computes `order = input.order ?? orderBetween(lastOrder, null)`, sets `createdAt = clock.now()`, writes all
    fields inside one `doc.transact(..., origin)`).
  - `update(id: string, patch: SmartViewPatch, origin?: WriteOrigin): SmartViewRecord | null` (updates only patched
    keys inside one transaction; when `patch.tags` is supplied, adds new tag IDs and deletes removed tag IDs on the
    nested `tags` `Y.Map` without replacing the `Y.Map` instance).
  - `move(id: string, order: string, origin?: WriteOrigin): SmartViewRecord | null` (validates `isValidOrderKey`).
  - `delete(id: string, origin?: WriteOrigin): void` (calls `smartViewsMap.delete(id)` in one transaction; **never**
    deletes, trashes, or mutates any notebook, folder, or tag — `LIB-5`).
- **Observation (`LibraryChange.smartViews: IdDiff`):** Extend `LibraryChange` and `libraryOf.observe` in
  `src/model/library.ts` to report `{ added, updated, deleted }` for `smartViews` (including deep changes to nested
  `tags` `Y.Map`s, matching `notebooks` observation).

### 2. Pure live evaluator & timezone-safe date predicates (`src/app/library/smartViews/evaluate.ts`)

- **Signature & live reactivity (`LIB-5`):**
  - `evaluateSmartView(filter: SmartViewFilter, notebooks: readonly NotebookEntry[], options: SmartViewEvalOptions):`
    `NotebookEntry[]` where `SmartViewEvalOptions` is `{ readonly nowMs: number; readonly timeZone?: string }`.
  - Runs purely over B9's in-memory `LibrarySnapshot.active` (`lib.notebooks.list()` filtered by
    `!isTrashed(entry) && !isPurgeValid(entry)` in `src/app/library/projection.ts`). Never calls `docStore.open` on any
    `nb:` or `pg:` document. When a notebook is created, starred, tagged, or edited (`lastModifiedMs` updated),
    `services.library.observe` triggers re-evaluation and matching notebooks appear or disappear automatically.
- **Predicate combination (logical AND across enabled dimensions):**
  - `hasActivePredicate(filter: SmartViewFilter): boolean` returns `true` iff `filter.tags.length > 0`,
    `filter.starred !== null`, or `(filter.dateField !== null && filter.datePreset !== null)`.
  - **Tag predicate:** When `filter.tags.length > 0`, `'all'` requires every `tagId` in `filter.tags` to be present in
    `entry.tags`; `'any'` requires at least one `tagId` in `filter.tags` to be present in `entry.tags`.
  - **Starred predicate:** When `filter.starred !== null`, requires `entry.starred === filter.starred`.
  - **Date predicate (timezone-safe):** When `filter.dateField !== null && filter.datePreset !== null`:
    - Timestamp is `editedAt(entry)` (`entry.lastModifiedMs ?? entry.createdAt.ms` from `src/app/library/projection.ts`)
      when `dateField === 'edited'`, or `entry.createdAt.ms` when `dateField === 'created'`.
    - Convert both `timestamp` and `options.nowMs` (`services.clock.now()`) to local calendar date tuples
      `(year, month, day)` and `'YYYY-MM-DD'` strings in
      `options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone` using cached
      `Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })` parts and convert
      each calendar date to an integer UTC epoch-day number `Math.floor(Date.UTC(y, m - 1, d) / 86_400_000)`:
      - `'today'`: `entryEpochDay === todayEpochDay`.
      - `'last7d'`: `entryEpochDay >= todayEpochDay - 6 && entryEpochDay <= todayEpochDay` (7 local calendar days
        inclusive of today, resilient to 23 h / 25 h DST transitions).
      - `'last30d'`: `entryEpochDay >= todayEpochDay - 29 && entryEpochDay <= todayEpochDay`.
      - `'custom'`: `(filter.dateFrom === null || entryYmd >= filter.dateFrom)` and
        `(filter.dateTo === null || entryYmd <= filter.dateTo)`
        (if both bounds are `null`, the custom date predicate is treated as inactive).

### 3. Sidebar section, result view & B9 seam (`src/app/library/smartViews/`, `01-library.md` §3)

- **B9 seam (`Sidebar.tsx` and `index.tsx` `// B9b` blocks; R1, R3):**
  - In `src/app/library/Sidebar.tsx`, immediately beneath the built-in views list (`All notebooks`, `Starred`,
    `Recent`, `Trash`) per `01-library.md` §3 item 3 (*"custom saved tag/date views list beneath Smart Views"*), render
    `<SmartViewsSidebarSection />`.
  - The active Smart View is the route `#/view/<viewId>` (R1); a missing id renders the R2 empty state.
- **Sidebar section (`SmartViewsSidebarSection.tsx`):**
  - Header row with `t('library.smartViewsHeading')` (`Smart Views`) and a `44×44 pt` `IconButton` (`icon="plus"`,
    `aria-label={t('library.newSmartView')}`, disabled when `readOnly`), opening `SmartViewSheet` in create mode.
  - Each saved `SmartViewRecord` renders as a `44 pt` min-height sidebar row (`icon="list-filter"`, name, live match
    count badge formatted with `formatNumber(count)`, `aria-current="page"` when active) plus a `44×44 pt` `ellipsis`
    `IconButton` (and long-press / right-click `ContextMenu`) with **Edit filter…**, **Rename…**, and **Delete…**
    (destructive).
- **Result view & header integration (`src/app/library/index.tsx`):**
  - When `activeSmartView` is selected, `LibraryView` sets the header title to `activeSmartView.name`, renders a filter
    summary pill bar with quick **Edit filter** (`library.editSmartView`), **Rename** (`library.renameSmartViewTitle`),
    and **Delete** (`library.deleteSmartViewTitle`) actions in the header, and feeds
    `evaluateSmartView(activeSmartView, snapshot.active, { nowMs: services.clock.now() })` (further narrowed by the top
    search query `q` if non-empty, sorted by `compareNotebooks(a, b, sort)`) into B9's existing `VirtualCollection`,
    `NotebookCard`, Grid/List toggle, sort menu, and multi-select batch bar.
  - **Rename flow:** Reuses B9's `OperationSheet` (`mode: 'text'`) or inline dialog with
    `t('library.renameSmartViewTitle')`.
  - **Delete confirmation (`LIB-5`):** Opens U1's `Dialog` (`role="alertdialog"`, initial focus on `Cancel` per
    `components.md` §6, body `t('library.deleteSmartViewBody', { name })` explicitly stating that notebooks matching the
    Smart View are not deleted).
  - **Mutations, history & read-only guard:** All create, update, move, and delete mutations execute via B9's
    `commit(label, write)` helper (`LOCAL_ORIGIN` + `services.docStore.flush()`) so B9's library-level undo/redo
    (`NotebookHistory` on `lib`) and offline sync queue work identically to folders and tags. When
    `services.model.isReadOnly('lib')` is `true` (`D4`), create/edit/rename/delete controls are disabled.

### 4. Create / Edit Smart View sheet & empty state (`SmartViewSheet.tsx`, design gap → V1)

- **Design gap note (for V1):** `01-library.md` §3 item 3 specifies Smart Views in the sidebar, and `PRD.md` `LIB-5`
  specifies tag + date + starred predicates, but `01-library.md` and `mockups/library.html` have no dedicated builder
  sheet mockup and `ia.md` §8 omits `library.smartView*` keys. Build the smallest compliant UI from U1 primitives and
  record the visual baseline gap in `docs/notes/B9b.md` for **V1**.
- **`SmartViewSheet` (`src/app/library/smartViews/SmartViewSheet.tsx`):**
  - Built on U1's `Sheet` (`max-width: calc(100vw - 32px)` at 320 pt Split View so horizontal overflow is zero, F2),
    `TextField`, `SegmentedControl`, `TagChip`, and `Button` (`min-height: 44px`, `touch-action: manipulation`):
    1. **Name field:** `TextField` (`label={t('library.smartViewNameLabel')}`, Scribble-compatible, required).
    2. **Tags predicate:** Multi-select list of existing library `#tags` rendered as `TagChip`s (`aria-pressed`), plus a
       2-segment `SegmentedControl` (`library.smartViewTagModeAny` / `library.smartViewTagModeAll`). If the library has
       no tags yet, show a subtle hint (`library.smartViewNoTagsHint`).
    3. **Starred predicate:** 3-segment `SegmentedControl` (`library.smartViewStarredAny`,
       `library.smartViewStarredOnly`, `library.smartViewUnstarredOnly`).
    4. **Date predicate:** `SegmentedControl` for field (`library.smartViewDateAny`, `library.smartViewDateEdited`,
       `library.smartViewDateCreated`); when a field is active, preset `SegmentedControl` (`library.smartViewDateToday`,
       `library.smartViewDateLast7d`, `library.smartViewDateLast30d`, `library.smartViewDateCustom`); when `'custom'` is
       selected, two native `<input type="date">` fields (`library.smartViewDateFrom`, `library.smartViewDateTo`) with
       validation that `dateFrom <= dateTo` when both are set.
    5. **Live preview & footer:** Footer displays live matching count (`library.smartViewMatchCount` / `One`) and
       `Cancel` / `Save` buttons (`Save` disabled when name is empty, no predicate is active, or custom date range is
       inverted).
- **Empty result state:** When an active Smart View matches zero notebooks, render U1's `EmptyState`
  (`icon="list-filter"`, title `t('library.emptySmartViewTitle')`, description `t('library.emptySmartViewBody')`,
  secondary action `t('library.editSmartView')` opening `SmartViewSheet` in edit mode).
- **Strings (`src/ui/strings/en.ts` `// region B9b`):** Add the missing `library.smartView*` and
  `library.emptySmartView*` keys in B9b's marked block with `// src: docs/design/screens/01-library.md §3 · PRD LIB-5`
  comments.

## Seams

- **Consumes:** `services.library` (`LibraryDoc`), `services.docStore.flush()`, `services.model.isReadOnly('lib')`,
  `services.clock.now()`; B9's `readLibrary`, `editedAt`, `compareNotebooks`, `OperationSheet`, `VirtualCollection`,
  and `NotebookCard`.
- **Exposes (`src/app/library/smartViews/index.ts`):** `SmartViewsSidebarSection`, `SmartViewSheet`,
  `evaluateSmartView`, `hasActivePredicate`, and types for B9's `Sidebar.tsx` and `index.tsx` and for V1 polish.

## Tests

- **Vitest — `src/model/accessors.test.ts` (`// B9b` block):**
  - `library.smartViews` CRUD (`create`, `get`, `list`, `update`, `move`, `delete`) with fractional-indexing order and
    deterministic tie-breaking (`compareOrderAndId`).
  - Concurrent Yjs merge on two `Y.Doc`s: simultaneous rename on Doc A and tag/date update on Doc B both survive after
    `Y.applyUpdateV2`; unknown keys on a `smartViews` entry `Y.Map` survive `update` and `move` (`D3`).
  - Deleting a Smart View leaves all `notebooks`, `folders`, and `tags` untouched (`LIB-5`).
- **Vitest — `src/app/library/smartViews/evaluate.test.ts` & `SmartViews.test.tsx`:**
  - Tag (`any` vs `all`), starred (`true` / `false` / `null`), and date (`edited` vs `created` across `today`,
    `last7d`, `last30d`, `custom`) predicates individually and combined with logical AND; trashed and purged notebooks
    are never returned.
  - **Timezone & DST matrix (`LIB-5`):** With an injected timestamp (`FakeClock`), evaluate `'today'`, `'last7d'`,
    `'last30d'`, and `'custom'` across `UTC`, `America/Los_Angeles` (UTC−8 / DST spring-forward & fall-back),
    `Asia/Tokyo` (UTC+9), and `Pacific/Auckland` (UTC+12/+13) for notebooks created/edited just before and just after
    local midnight (e.g. `2026-03-08T06:30:00Z`, which is `2026-03-07` in Los Angeles and `2026-03-08` in UTC/Tokyo).
  - Live snapshot reactivity: creating or tagging a notebook in `lib` updates `SmartViewsSidebarSection` match counts
    and the active Smart View list without loading any `nb:` doc (`vi.spyOn(services.docStore, 'open')` not called).
  - Read-only `lib` (`D4`) disables create/edit/rename/delete; `axe` 0 violations on `SmartViewSheet` and sidebar rows.
- **Playwright (`e2e/b9b-smart-views.spec.ts`, projects per R8):**
  - Create a Smart View filtering by `#tag` + `Starred only` + `Last 7 days`, verify the live count and filtered
    cards, create a new matching notebook and verify it appears automatically, edit and rename the Smart View, reload
    offline on `#/view/<id>` and verify persistence, then delete the Smart View and verify the underlying notebooks
    remain in `All notebooks`. Open `#/view/<unknown id>` and verify the R2 empty state.
  - A separate `@layout` test verifies zero horizontal overflow at 320 pt width (F2, R8).

## Out of scope

- Full-text or handwriting query predicates inside Smart Views (search is `B10`).
- Router changes beyond R1, or opening per-notebook `nb:` / `pg:` documents during evaluation.

## Acceptance checklist

- [ ] `library.smartViews` persists in `lib`, merges per-field across Yjs peers, preserves unknown fields (`D3`), and
      deletes zero notebooks on Smart View deletion (`LIB-5`).
- [ ] `evaluateSmartView` runs over `LibrarySnapshot` with zero `nb:` / `pg:` loads and passes the multi-timezone
      Vitest suite (`UTC`, `America/Los_Angeles`, `Asia/Tokyo`, `Pacific/Auckland`).
- [ ] Create, edit, rename, and delete UI works across iPad portrait, landscape, and 320 pt Split View with 44×44 pt
      targets and 0 `axe` violations.
- [ ] `scripts/check-changed.sh` passes while building, and one full CI through `scripts/ci-slot.sh -p 5893` passes
      (R8).

## Hand-off extras (`docs/notes/B9b.md`)

- Record the exact `// B9b` seam lines touched in `Sidebar.tsx`, `index.tsx`, and `src/model/library.ts`, the R1
  router lines, the new `en.ts` keys added, and any visual polish notes for **V1**.

## Wave-1 / Wave-2 / Wave-3a names used

- From B2 (`src/model/library.ts`): `libraryOf`, `LibraryDoc`, `NotebookEntry`, `TagRecord`, `WriteOrigin`,
  `LOCAL_ORIGIN`, `IdDiff`, `LibraryChange`, `orderBetween`, `isValidOrderKey`, `compareOrderAndId`, `newId`,
  `isTrashed`, `isPurgeValid`.
- From B9 (`src/app/library/`): `readLibrary`, `LibrarySnapshot`, `editedAt`, `compareNotebooks`, `OperationSheet`,
  `VirtualCollection`, `NotebookCard`, `Sidebar`.
- From U1 (`src/ui/`): `Sheet`, `Dialog`, `ContextMenu`, `Button`, `IconButton`, `TextField`, `SegmentedControl`,
  `TagChip`, `EmptyState`, `Icon`, `t`, `formatNumber`.
